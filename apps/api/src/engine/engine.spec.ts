import { describe, expect, it } from 'vitest';
import {
  assignBalancedGroups,
  assignPitchTimeSlots,
  generateBergerRoundRobin,
  generateKnockoutTree,
} from './scheduler';
import { computeStandings, computeTopScorers } from './standings';

describe('PitchOps Scheduling Algorithms', () => {
  it('generates complete Berger Round-Robin for odd team count (5 teams -> 10 unique pairings)', () => {
    const teams = Array.from({ length: 5 }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Team ${i + 1}`,
      seed: i + 1,
    }));

    const matches = generateBergerRoundRobin(teams, 'A');
    expect(matches).toHaveLength(10); // C(5,2) = 10

    const pairs = new Set(
      matches.map((m) => [m.homeTeamId, m.awayTeamId].sort().join(':')),
    );
    expect(pairs.size).toBe(10);
  });

  it('assigns conflict-free pitch & time slots without simultaneous team overlap', () => {
    const teams = Array.from({ length: 6 }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Team ${i + 1}`,
      seed: i + 1,
    }));
    const raw = generateBergerRoundRobin(teams, 'A');
    const scheduled = assignPitchTimeSlots(raw, {
      pitches: ['Pitch A', 'Pitch B'],
      startTime: new Date('2026-06-01T08:00:00Z'),
      matchDurationMin: 40,
      breakMin: 10,
      minRestSlots: 1,
    });

    expect(scheduled).toHaveLength(15);
    const usedPitchAtTime = new Set<string>();
    const usedTeamAtTime = new Set<string>();

    for (const m of scheduled) {
      const ts = m.scheduledAt!.toISOString();
      const pitchKey = `${ts}::${m.pitch}`;
      expect(usedPitchAtTime.has(pitchKey)).toBe(false);
      usedPitchAtTime.add(pitchKey);

      for (const tid of [m.homeTeamId, m.awayTeamId]) {
        const teamKey = `${ts}::${tid}`;
        expect(usedTeamAtTime.has(teamKey)).toBe(false);
        usedTeamAtTime.add(teamKey);
      }
    }
  });

  it('wires knockout tree properly and auto-advances BYEs for 6-team bracket', () => {
    const teams = Array.from({ length: 6 }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Seed ${i + 1}`,
      seed: i + 1,
    }));

    const bracket = generateKnockoutTree(teams);
    // 8-slot bracket = 4 QF + 2 SF + 1 Final = 7 match nodes
    expect(bracket).toHaveLength(7);

    const sf1 = bracket.find((m) => m.tempId === 'ko-r2-m1')!;
    const sf2 = bracket.find((m) => m.tempId === 'ko-r2-m2')!;
    const finalMatch = bracket.find((m) => m.tempId === 'ko-r3-m1')!;

    // Seeds #1 and #2 get automatic BYEs straight into Semifinals!
    expect([sf1.homeTeamId, sf1.awayTeamId]).toContain('t1');
    expect([sf2.homeTeamId, sf2.awayTeamId]).toContain('t2');
    expect(sf1.nextTempId).toBe(finalMatch.tempId);
    expect(sf2.nextTempId).toBe(finalMatch.tempId);
  });

  it('snake-drafts 8 teams evenly across 2 groups', () => {
    const teams = Array.from({ length: 8 }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Seed ${i + 1}`,
      seed: i + 1,
    }));
    const groups = assignBalancedGroups(teams, 2);
    expect(groups.get('A')!.map((t) => t.seed)).toEqual([1, 4, 5, 8]);
    expect(groups.get('B')!.map((t) => t.seed)).toEqual([2, 3, 6, 7]);
  });
});

describe('PitchOps FIFA/UEFA Tie-Breaker Standings Engine', () => {
  const mkTeam = (id: string, seed: number) => ({
    id,
    name: `FC ${id}`,
    shortCode: id,
    color: '#10b981',
    groupName: 'A',
    seed,
  });

  it('breaks a 2-way points tie using Head-to-Head even when overall GD is lower', () => {
    const teams = [mkTeam('A', 1), mkTeam('B', 2), mkTeam('C', 3)];
    const matches = [
      // A beats B 1-0 (H2H advantage A)
      { homeTeamId: 'A', awayTeamId: 'B', homeScore: 1, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      // B crushes C 5-0 (B has +4 overall GD, A has 0 overall GD after losing 0-1 to C!)
      { homeTeamId: 'B', awayTeamId: 'C', homeScore: 5, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      // Wait: if A beat C 1-0, A has 6 pts; instead make C beat A? No, C would also have 3 pts (3-way tie).
      // Use a 4th team D so only A and B are tied at 6 pts!
    ];
    teams.push(mkTeam('D', 4));
    matches.push(
      { homeTeamId: 'A', awayTeamId: 'C', homeScore: 1, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'B', awayTeamId: 'D', homeScore: 4, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'D', awayTeamId: 'A', homeScore: 1, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
    );

    // Both A and B have 6 pts; B has GD +8 while A has GD +1, yet A beat B 1-0 H2H!
    const table = computeStandings(teams, matches);
    expect(table[0]!.teamId).toBe('A');
    expect(table[1]!.teamId).toBe('B');
    expect(table[0]!.tieBreakerNote).toBe('H2H pts');
  });

  it('breaks a completely identical tie via Fair-Play card penalty score', () => {
    const teams = [mkTeam('CLEAN', 2), mkTeam('ROUGH', 1)];
    const matches = [
      // 1-1 draw; ROUGH got 1 red card (-3 pts) while CLEAN got 1 yellow (-1 pt)
      {
        homeTeamId: 'CLEAN',
        awayTeamId: 'ROUGH',
        homeScore: 1,
        awayScore: 1,
        homeYellowCards: 1,
        awayYellowCards: 0,
        homeRedCards: 0,
        awayRedCards: 1,
        status: 'finished',
      },
    ];

    const table = computeStandings(teams, matches);
    expect(table[0]!.teamId).toBe('CLEAN');
    expect(table[0]!.fairPlayPoints).toBe(-1);
    expect(table[1]!.fairPlayPoints).toBe(-3);
    expect(table[0]!.tieBreakerNote).toBe('Fair-Play');
  });

  it('aggregates top scorers cleanly', () => {
    const scorers = computeTopScorers(
      [
        { type: 'goal', playerName: 'Nguyen Van A', teamId: 't1' },
        { type: 'goal', playerName: 'Nguyen Van A', teamId: 't1' },
        { type: 'own_goal', playerName: 'Unlucky Defender', teamId: 't2' },
        { type: 'goal', playerName: 'Tran Minh B', teamId: 't2' },
      ],
      [
        { id: 't1', name: 'FC Pho Hien', shortCode: 'PHN' },
        { id: 't2', name: 'Ecopark FC', shortCode: 'ECO' },
      ],
    );
    expect(scorers).toHaveLength(2);
    expect(scorers[0]!.playerName).toBe('Nguyen Van A');
    expect(scorers[0]!.goals).toBe(2);
  });
});
