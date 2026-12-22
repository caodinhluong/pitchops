export interface StandingTeamInput {
  id: string;
  name: string;
  shortCode: string;
  color: string;
  groupName: string | null;
  seed: number;
}

export interface StandingMatchInput {
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  homeYellowCards: number;
  awayYellowCards: number;
  homeRedCards: number;
  awayRedCards: number;
  status: string;
  finishedAt?: Date | null;
}

export interface ScoringRules {
  winPoints: number;
  drawPoints: number;
}

export interface StandingRow {
  rank: number;
  teamId: string;
  teamName: string;
  shortCode: string;
  color: string;
  groupName: string | null;
  seed: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  yellowCards: number;
  redCards: number;
  fairPlayPoints: number; // 0 is cleanest; yellow=-1, red=-3
  form: Array<'W' | 'D' | 'L'>;
  tieBreakerNote?: string;
}

interface MiniStats {
  points: number;
  goalDifference: number;
  goalsFor: number;
}

function computeMiniLeague(
  tiedTeamIds: Set<string>,
  finishedMatches: StandingMatchInput[],
  rules: ScoringRules,
): Map<string, MiniStats> {
  const map = new Map<string, MiniStats>();
  for (const id of tiedTeamIds) {
    map.set(id, { points: 0, goalDifference: 0, goalsFor: 0 });
  }

  for (const m of finishedMatches) {
    if (!m.homeTeamId || !m.awayTeamId) continue;
    if (!tiedTeamIds.has(m.homeTeamId) || !tiedTeamIds.has(m.awayTeamId)) continue;

    const h = map.get(m.homeTeamId)!;
    const a = map.get(m.awayTeamId)!;
    h.goalsFor += m.homeScore;
    h.goalDifference += m.homeScore - m.awayScore;
    a.goalsFor += m.awayScore;
    a.goalDifference += m.awayScore - m.homeScore;

    if (m.homeScore > m.awayScore) {
      h.points += rules.winPoints;
    } else if (m.awayScore > m.homeScore) {
      a.points += rules.winPoints;
    } else {
      h.points += rules.drawPoints;
      a.points += rules.drawPoints;
    }
  }
  return map;
}

/**
 * FIFA / UEFA Multi-Criteria Standings Engine:
 * 1. Total Points
 * 2. Head-to-Head Mini-League among tied teams (H2H Points -> H2H GD -> H2H GF)
 * 3. Overall Goal Difference
 * 4. Overall Goals Scored
 * 5. Fair-Play Disciplinary Points (yellow = -1, red = -3)
 * 6. Seed / Name deterministic fallback
 */
export function computeStandings(
  teams: StandingTeamInput[],
  matches: StandingMatchInput[],
  rules: ScoringRules = { winPoints: 3, drawPoints: 1 },
): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const t of teams) {
    rows.set(t.id, {
      rank: 0,
      teamId: t.id,
      teamName: t.name,
      shortCode: t.shortCode,
      color: t.color,
      groupName: t.groupName,
      seed: t.seed,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 0,
      yellowCards: 0,
      redCards: 0,
      fairPlayPoints: 0,
      form: [],
    });
  }

  const finished = matches.filter((m) => m.status === 'finished' && m.homeTeamId && m.awayTeamId);

  for (const m of finished) {
    const home = rows.get(m.homeTeamId!);
    const away = rows.get(m.awayTeamId!);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.goalsFor += m.homeScore;
    home.goalsAgainst += m.awayScore;
    away.goalsFor += m.awayScore;
    away.goalsAgainst += m.homeScore;
    home.yellowCards += m.homeYellowCards;
    home.redCards += m.homeRedCards;
    away.yellowCards += m.awayYellowCards;
    away.redCards += m.awayRedCards;

    if (m.homeScore > m.awayScore) {
      home.won += 1;
      home.points += rules.winPoints;
      home.form.push('W');
      away.lost += 1;
      away.form.push('L');
    } else if (m.awayScore > m.homeScore) {
      away.won += 1;
      away.points += rules.winPoints;
      away.form.push('W');
      home.lost += 1;
      home.form.push('L');
    } else {
      home.drawn += 1;
      away.drawn += 1;
      home.points += rules.drawPoints;
      away.points += rules.drawPoints;
      home.form.push('D');
      away.form.push('D');
    }
  }

  for (const r of rows.values()) {
    r.goalDifference = r.goalsFor - r.goalsAgainst;
    r.fairPlayPoints = -(r.yellowCards * 1 + r.redCards * 3);
    r.form = r.form.slice(-5);
  }

  // Group by total points first so head-to-head mini-league is computed ONLY among teams tied on points
  const byPoints = new Map<number, StandingRow[]>();
  for (const r of rows.values()) {
    const bucket = byPoints.get(r.points) ?? [];
    bucket.push(r);
    byPoints.set(r.points, bucket);
  }

  const sortedPoints = Array.from(byPoints.keys()).sort((a, b) => b - a);
  const finalOrder: StandingRow[] = [];

  for (const pts of sortedPoints) {
    const tied = byPoints.get(pts)!;
    if (tied.length === 1) {
      finalOrder.push(tied[0]!);
      continue;
    }

    const tiedSet = new Set(tied.map((t) => t.teamId));
    const h2h = computeMiniLeague(tiedSet, finished, rules);

    tied.sort((a, b) => {
      const ha = h2h.get(a.teamId)!;
      const hb = h2h.get(b.teamId)!;
      if (hb.points !== ha.points) {
        a.tieBreakerNote = 'H2H pts';
        b.tieBreakerNote = 'H2H pts';
        return hb.points - ha.points;
      }
      if (hb.goalDifference !== ha.goalDifference) {
        a.tieBreakerNote = 'H2H GD';
        b.tieBreakerNote = 'H2H GD';
        return hb.goalDifference - ha.goalDifference;
      }
      if (hb.goalsFor !== ha.goalsFor) {
        a.tieBreakerNote = 'H2H GF';
        b.tieBreakerNote = 'H2H GF';
        return hb.goalsFor - ha.goalsFor;
      }
      if (b.goalDifference !== a.goalDifference) return b.goalDifference - a.goalDifference;
      if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
      if (b.fairPlayPoints !== a.fairPlayPoints) {
        a.tieBreakerNote = 'Fair-Play';
        b.tieBreakerNote = 'Fair-Play';
        return b.fairPlayPoints - a.fairPlayPoints;
      }
      if (a.seed !== b.seed) return a.seed - b.seed;
      return a.teamName.localeCompare(b.teamName);
    });

    finalOrder.push(...tied);
  }

  finalOrder.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return finalOrder;
}

export interface TopScorerRow {
  playerName: string;
  teamId: string;
  teamName: string;
  shortCode: string;
  goals: number;
}

export function computeTopScorers(
  events: Array<{ type: string; playerName: string | null; teamId: string | null }>,
  teams: Array<{ id: string; name: string; shortCode: string }>,
): TopScorerRow[] {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const counts = new Map<string, TopScorerRow>();

  for (const ev of events) {
    if (ev.type !== 'goal' || !ev.playerName || !ev.teamId) continue;
    const team = teamMap.get(ev.teamId);
    if (!team) continue;
    const key = `${ev.teamId}::${ev.playerName.trim().toLowerCase()}`;
    const existing = counts.get(key);
    if (existing) {
      existing.goals += 1;
    } else {
      counts.set(key, {
        playerName: ev.playerName.trim(),
        teamId: team.id,
        teamName: team.name,
        shortCode: team.shortCode,
        goals: 1,
      });
    }
  }

  return Array.from(counts.values())
    .sort((a, b) => b.goals - a.goals || a.playerName.localeCompare(b.playerName))
    .slice(0, 10);
}
