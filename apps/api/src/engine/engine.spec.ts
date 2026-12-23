import { describe, expect, it } from 'vitest';
import {
  assignBalancedGroups,
  assignPitchTimeSlots,
  detectScheduleConflicts,
  generateBergerRoundRobin,
  generateKnockoutTree,
} from './scheduler';
import {
  computeStandings,
  computeSuspensions,
  computeTopScorers,
} from './standings';
import { recomputeMatchStateFromEvents } from './match-ledger';
import { buildStandingsCsv, buildTournamentIcs } from './calendar';

describe('PitchOps v2 Scheduling Algorithms', () => {
  it('generates complete Berger Round-Robin for odd team count (5 teams -> 10 unique pairings)', () => {
    const teams = Array.from({ length: 5 }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Team ${i + 1}`,
      seed: i + 1,
    }));

    const matches = generateBergerRoundRobin(teams, 'A', 1);
    expect(matches).toHaveLength(10);

    const pairs = new Set(
      matches.map((m) => [m.homeTeamId, m.awayTeamId].sort().join(':')),
    );
    expect(pairs.size).toBe(10);
  });

  it('generates Double Round-Robin (legs=2) with mirrored home/away fixtures', () => {
    const teams = Array.from({ length: 4 }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Team ${i + 1}`,
      seed: i + 1,
    }));

    const matches = generateBergerRoundRobin(teams, 'A', 2);
    expect(matches).toHaveLength(12); // 6 leg 1 + 6 leg 2

    const directedPairs = new Set(matches.map((m) => `${m.homeTeamId}->${m.awayTeamId}`));
    expect(directedPairs.size).toBe(12);
    for (const m of matches.slice(0, 6)) {
      expect(directedPairs.has(`${m.awayTeamId}->${m.homeTeamId}`)).toBe(true);
    }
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

  it('wires knockout tree with BYEs AND optional 3rd-Place Playoff fed by Semifinal losers', () => {
    const teams = Array.from({ length: 6 }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Seed ${i + 1}`,
      seed: i + 1,
    }));

    const bracket = generateKnockoutTree(teams, true);
    // 4 QF + 2 SF + 1 Final + 1 Third Place = 8 nodes
    expect(bracket).toHaveLength(8);

    const sf1 = bracket.find((m) => m.tempId === 'ko-r2-m1')!;
    const sf2 = bracket.find((m) => m.tempId === 'ko-r2-m2')!;
    const finalMatch = bracket.find((m) => m.tempId === 'ko-r3-m1')!;
    const thirdPlace = bracket.find((m) => m.isThirdPlace)!;

    expect([sf1.homeTeamId, sf1.awayTeamId]).toContain('t1');
    expect([sf2.homeTeamId, sf2.awayTeamId]).toContain('t2');
    expect(sf1.nextTempId).toBe(finalMatch.tempId);
    expect(sf2.nextTempId).toBe(finalMatch.tempId);
    expect(sf1.loserNextTempId).toBe(thirdPlace.tempId);
    expect(sf1.loserNextSlot).toBe('home');
    expect(sf2.loserNextTempId).toBe(thirdPlace.tempId);
    expect(sf2.loserNextSlot).toBe('away');
  });

  it('detects both pitch double-bookings and team overlap conflicts cleanly', () => {
    const base = new Date('2026-06-01T10:00:00Z');
    const existing = [
      {
        id: 'm1',
        label: 'Group A · R1',
        pitch: 'Pitch A',
        scheduledAt: base,
        homeTeamId: 't1',
        awayTeamId: 't2',
        status: 'scheduled',
      },
    ];

    // Overlapping pitch 20 mins later (duration 40 + break 10 = 50 min window)
    const pitchConflict = detectScheduleConflicts(
      {
        matchId: 'm2',
        pitch: 'Pitch A',
        scheduledAt: new Date(base.getTime() + 20 * 60_000),
        homeTeamId: 't3',
        awayTeamId: 't4',
      },
      existing,
      40,
      10,
    );
    expect(pitchConflict).toHaveLength(1);
    expect(pitchConflict[0]!.type).toBe('pitch');

    // Different pitch but team t1 already playing!
    const teamConflict = detectScheduleConflicts(
      {
        matchId: 'm2',
        pitch: 'Pitch B',
        scheduledAt: new Date(base.getTime() + 10 * 60_000),
        homeTeamId: 't1',
        awayTeamId: 't4',
      },
      existing,
      40,
      10,
    );
    expect(teamConflict).toHaveLength(1);
    expect(teamConflict[0]!.type).toBe('team');

    // Exact boundary after duration + break -> zero conflict
    const clean = detectScheduleConflicts(
      {
        matchId: 'm2',
        pitch: 'Pitch A',
        scheduledAt: new Date(base.getTime() + 50 * 60_000),
        homeTeamId: 't1',
        awayTeamId: 't4',
      },
      existing,
      40,
      10,
    );
    expect(clean).toHaveLength(0);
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

describe('PitchOps v2 FIFA Standings, Assists & Suspension Engine', () => {
  const mkTeam = (id: string, seed: number) => ({
    id,
    name: `FC ${id}`,
    shortCode: id,
    color: '#10b981',
    groupName: 'A',
    seed,
  });

  it('breaks a 2-way points tie using Head-to-Head even when overall GD is lower', () => {
    const teams = [mkTeam('A', 1), mkTeam('B', 2), mkTeam('C', 3), mkTeam('D', 4)];
    const matches = [
      { homeTeamId: 'A', awayTeamId: 'B', homeScore: 1, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'B', awayTeamId: 'C', homeScore: 5, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'A', awayTeamId: 'C', homeScore: 1, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'B', awayTeamId: 'D', homeScore: 4, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'D', awayTeamId: 'A', homeScore: 1, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
    ];

    const table = computeStandings(teams, matches);
    expect(table[0]!.teamId).toBe('A');
    expect(table[1]!.teamId).toBe('B');
    expect(table[0]!.tieBreakerNote).toBe('H2H pts');
  });

  it('breaks a 3-way circular points tie (A>B, B>C, C>A) via H2H Goal Difference', () => {
    const teams = [mkTeam('A', 1), mkTeam('B', 2), mkTeam('C', 3)];
    const matches = [
      // All 3 teams finish with 3 pts each:
      // A beats B 3-0 (A +3, B -3)
      // B beats C 2-1 (B +1, C -1)
      // C beats A 1-0 (C +1, A -1)
      // H2H GD: A = +2, C = 0, B = -2!
      { homeTeamId: 'A', awayTeamId: 'B', homeScore: 3, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'B', awayTeamId: 'C', homeScore: 2, awayScore: 1, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
      { homeTeamId: 'C', awayTeamId: 'A', homeScore: 1, awayScore: 0, homeYellowCards: 0, awayYellowCards: 0, homeRedCards: 0, awayRedCards: 0, status: 'finished' },
    ];

    const table = computeStandings(teams, matches);
    expect(table.map((r) => r.teamId)).toEqual(['A', 'C', 'B']);
    expect(table[0]!.tieBreakerNote).toBe('H2H GD');
  });

  it('breaks an identical tie via Fair-Play card penalty score', () => {
    const teams = [mkTeam('CLEAN', 2), mkTeam('ROUGH', 1)];
    const matches = [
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

  it('aggregates Golden Boot + Assists and flags Red / 2nd-Yellow / Accumulated Yellow suspensions', () => {
    const teams = [
      { id: 't1', name: 'FC Pho Hien', shortCode: 'PHN' },
      { id: 't2', name: 'Ecopark FC', shortCode: 'ECO' },
    ];
    const events = [
      { matchId: 'm1', type: 'goal', playerName: 'Nguyen Van A', assistPlayerName: 'Tran Minh B', teamId: 't1' },
      { matchId: 'm1', type: 'goal', playerName: 'Nguyen Van A', assistPlayerName: 'Tran Minh B', teamId: 't1' },
      { matchId: 'm1', type: 'yellow_card', playerName: 'Tough Def', teamId: 't2' },
      { matchId: 'm1', type: 'yellow_card', playerName: 'Tough Def', teamId: 't2' }, // 2nd yellow in same match
      { matchId: 'm1', type: 'yellow_card', playerName: 'Accum Mid', teamId: 't1' },
      { matchId: 'm2', type: 'yellow_card', playerName: 'Accum Mid', teamId: 't1' }, // 2 yellows across 2 matches
      { matchId: 'm2', type: 'red_card', playerName: 'Red Keeper', teamId: 't2' },
    ];

    const scorers = computeTopScorers(events, teams);
    expect(scorers[0]!.playerName).toBe('Nguyen Van A');
    expect(scorers[0]!.goals).toBe(2);
    expect(scorers[1]!.playerName).toBe('Tran Minh B');
    expect(scorers[1]!.assists).toBe(2);

    const suspensions = computeSuspensions(events, teams, 2);
    expect(suspensions).toHaveLength(3);
    expect(suspensions.find((s) => s.playerName === 'Red Keeper')?.reason).toContain('Direct Red');
    expect(suspensions.find((s) => s.playerName === 'Tough Def')?.secondYellowSentOff).toBe(true);
    expect(suspensions.find((s) => s.playerName === 'Accum Mid')?.reason).toContain('Accumulated Yellow');
  });
});

describe('PitchOps v2 Event-Sourced Match Ledger & Exports', () => {
  it('recomputes score, 2nd-yellow auto-red, penalty shootout winner, and clean undo rollback', () => {
    const meta = { stage: 'knockout', homeTeamId: 'h1', awayTeamId: 'a1' };
    const events = [
      { type: 'kickoff', teamId: null, playerName: null, minute: 0 },
      { type: 'goal', teamId: 'h1', playerName: 'Striker', minute: 12 },
      { type: 'own_goal', teamId: 'h1', playerName: 'Unlucky', minute: 30 }, // 1-1
      { type: 'yellow_card', teamId: 'a1', playerName: 'Defender', minute: 40 },
      { type: 'yellow_card', teamId: 'a1', playerName: 'Defender', minute: 65 }, // 2nd yellow = auto red!
      { type: 'penalty_scored', teamId: 'h1', playerName: 'Kicker 1', minute: 120 },
      { type: 'penalty_scored', teamId: 'h1', playerName: 'Kicker 2', minute: 120 },
      { type: 'penalty_scored', teamId: 'a1', playerName: 'Away 1', minute: 120 },
      { type: 'fulltime', teamId: null, playerName: null, minute: 120 },
    ];

    const state = recomputeMatchStateFromEvents(meta, events);
    expect(state.homeScore).toBe(1);
    expect(state.awayScore).toBe(1);
    expect(state.awayYellowCards).toBe(2);
    expect(state.awayRedCards).toBe(1);
    expect(state.autoRedCardPlayers).toEqual(['Defender']);
    expect(state.homePenaltyScore).toBe(2);
    expect(state.awayPenaltyScore).toBe(1);
    expect(state.status).toBe('finished');
    expect(state.winnerTeamId).toBe('h1');
    expect(state.loserTeamId).toBe('a1');

    // Undo the 2nd yellow and fulltime -> reverts cleanly to penalties with 0 red cards!
    const undone = recomputeMatchStateFromEvents(
      meta,
      events.filter((e) => !(e.type === 'yellow_card' && e.minute === 65) && e.type !== 'fulltime'),
    );
    expect(undone.awayRedCards).toBe(0);
    expect(undone.status).toBe('penalties');
    expect(undone.winnerTeamId).toBeNull();
  });

  it('generates RFC-5545 .ics calendar and RFC-4180 standings .csv cleanly', () => {
    const ics = buildTournamentIcs(
      { id: 't1', name: 'Spring Cup', slug: 'spring-cup', sport: 'football', matchDurationMin: 40 },
      [
        {
          id: 'm1',
          label: 'Group A · R1',
          stage: 'group',
          pitch: 'Pitch A',
          scheduledAt: new Date('2026-06-01T08:00:00Z'),
          status: 'scheduled',
          homeScore: 0,
          awayScore: 0,
          homeTeam: { name: 'Alpha FC', shortCode: 'ALP' },
          awayTeam: { name: 'Beta FC', shortCode: 'BET' },
        },
      ],
    );
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('UID:m1@pitchops.live');
    expect(ics).toContain('SUMMARY:Alpha FC vs Beta FC');
    expect(ics).toContain('END:VCALENDAR');

    const csv = buildStandingsCsv({
      A: [
        {
          rank: 1,
          teamId: 't1',
          teamName: 'Alpha, FC',
          shortCode: 'ALP',
          color: '#10b981',
          groupName: 'A',
          seed: 1,
          played: 1,
          won: 1,
          drawn: 0,
          lost: 0,
          goalsFor: 2,
          goalsAgainst: 0,
          goalDifference: 2,
          points: 3,
          yellowCards: 0,
          redCards: 0,
          fairPlayPoints: 0,
          form: ['W'],
        },
      ],
    });
    expect(csv).toContain('Group,Rank,Team');
    expect(csv).toContain('"Alpha, FC"');
  });
});
