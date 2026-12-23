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

function resolveTiedGroup(
  tied: StandingRow[],
  finished: StandingMatchInput[],
  rules: ScoringRules,
  depth = 0,
): StandingRow[] {
  if (tied.length <= 1) return tied;

  const tiedSet = new Set(tied.map((t) => t.teamId));
  const h2h = computeMiniLeague(tiedSet, finished, rules);

  // Check if H2H mini-league separates any subset of teams
  const buckets = new Map<string, StandingRow[]>();
  for (const row of tied) {
    const st = h2h.get(row.teamId)!;
    const key = `${st.points}|${st.goalDifference}|${st.goalsFor}`;
    const arr = buckets.get(key) ?? [];
    arr.push(row);
    buckets.set(key, arr);
  }

  // If H2H produced multiple distinct buckets, sort buckets by H2H metrics and recursively resolve any remaining sub-ties!
  if (buckets.size > 1 && depth < 3) {
    const orderedKeys = Array.from(buckets.keys()).sort((ka, kb) => {
      const [pa, gda, gfa] = ka.split('|').map(Number);
      const [pb, gdb, gfb] = kb.split('|').map(Number);
      if (pb! !== pa!) return pb! - pa!;
      if (gdb! !== gda!) return gdb! - gda!;
      return gfb! - gfa!;
    });

    // Determine which H2H metric separated the top buckets for clear UI badges
    const allStats = Array.from(h2h.values());
    const distinctPts = new Set(allStats.map((s) => s.points)).size > 1;
    const distinctGd = new Set(allStats.map((s) => s.goalDifference)).size > 1;
    const h2hBadge = distinctPts ? 'H2H pts' : distinctGd ? 'H2H GD' : 'H2H GF';

    const out: StandingRow[] = [];
    for (const k of orderedKeys) {
      const sub = buckets.get(k)!;
      for (const r of sub) {
        if (!r.tieBreakerNote) r.tieBreakerNote = h2hBadge;
      }
      out.push(...(sub.length > 1 ? resolveTiedGroup(sub, finished, rules, depth + 1) : sub));
    }
    return out;
  }

  // H2H was completely deadlocked (e.g. 3-way circular 1-0 wins) -> fall through to Overall GD -> GF -> Fair-Play -> Seed
  return [...tied].sort((a, b) => {
    if (b.goalDifference !== a.goalDifference) {
      if (!a.tieBreakerNote) a.tieBreakerNote = 'Overall GD';
      if (!b.tieBreakerNote) b.tieBreakerNote = 'Overall GD';
      return b.goalDifference - a.goalDifference;
    }
    if (b.goalsFor !== a.goalsFor) {
      if (!a.tieBreakerNote) a.tieBreakerNote = 'Overall GF';
      if (!b.tieBreakerNote) b.tieBreakerNote = 'Overall GF';
      return b.goalsFor - a.goalsFor;
    }
    if (b.fairPlayPoints !== a.fairPlayPoints) {
      a.tieBreakerNote = 'Fair-Play';
      b.tieBreakerNote = 'Fair-Play';
      return b.fairPlayPoints - a.fairPlayPoints;
    }
    if (a.seed !== b.seed) return a.seed - b.seed;
    return a.teamName.localeCompare(b.teamName);
  });
}

/**
 * FIFA / UEFA Multi-Criteria Standings Engine:
 * 1. Total Points
 * 2. Recursive Head-to-Head Mini-League among tied teams (H2H Points -> H2H GD -> H2H GF)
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

  const finished = matches.filter(
    (m) => m.status === 'finished' && m.homeTeamId && m.awayTeamId,
  );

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
    finalOrder.push(...resolveTiedGroup(tied, finished, rules));
  }

  finalOrder.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return finalOrder;
}

export interface PlayerEventInput {
  matchId?: string;
  type: string;
  playerName: string | null;
  assistPlayerName?: string | null;
  teamId: string | null;
}

export interface TopScorerRow {
  playerName: string;
  teamId: string;
  teamName: string;
  shortCode: string;
  goals: number;
  assists: number;
  yellowCards: number;
  redCards: number;
  goalContributions: number;
}

export function computeTopScorers(
  events: PlayerEventInput[],
  teams: Array<{ id: string; name: string; shortCode: string }>,
): TopScorerRow[] {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const stats = new Map<string, TopScorerRow>();

  const ensure = (teamId: string, rawName: string): TopScorerRow | null => {
    const team = teamMap.get(teamId);
    const clean = rawName.trim();
    if (!team || !clean) return null;
    const key = `${teamId}::${clean.toLowerCase()}`;
    let row = stats.get(key);
    if (!row) {
      row = {
        playerName: clean,
        teamId: team.id,
        teamName: team.name,
        shortCode: team.shortCode,
        goals: 0,
        assists: 0,
        yellowCards: 0,
        redCards: 0,
        goalContributions: 0,
      };
      stats.set(key, row);
    }
    return row;
  };

  for (const ev of events) {
    if (!ev.teamId) continue;
    if (ev.type === 'goal') {
      if (ev.playerName) {
        const scorer = ensure(ev.teamId, ev.playerName);
        if (scorer) {
          scorer.goals += 1;
          scorer.goalContributions += 1;
        }
      }
      if (ev.assistPlayerName) {
        const assister = ensure(ev.teamId, ev.assistPlayerName);
        if (assister) {
          assister.assists += 1;
          assister.goalContributions += 1;
        }
      }
    } else if (ev.type === 'yellow_card' && ev.playerName) {
      const p = ensure(ev.teamId, ev.playerName);
      if (p) p.yellowCards += 1;
    } else if (ev.type === 'red_card' && ev.playerName) {
      const p = ensure(ev.teamId, ev.playerName);
      if (p) p.redCards += 1;
    }
  }

  return Array.from(stats.values())
    .filter((s) => s.goals > 0 || s.assists > 0)
    .sort(
      (a, b) =>
        b.goals - a.goals ||
        b.assists - a.assists ||
        a.playerName.localeCompare(b.playerName),
    )
    .slice(0, 15);
}

export interface SuspensionRow {
  playerName: string;
  teamId: string;
  teamName: string;
  shortCode: string;
  yellowCards: number;
  redCards: number;
  secondYellowSentOff: boolean;
  reason: string;
}

/**
 * Flags players subject to disciplinary suspension:
 * - Any direct Red Card
 * - Two Yellow Cards in a single match (auto send-off)
 * - Accumulated Yellow Cards across the tournament >= `yellowLimit`
 */
export function computeSuspensions(
  events: PlayerEventInput[],
  teams: Array<{ id: string; name: string; shortCode: string }>,
  yellowLimit = 2,
): SuspensionRow[] {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const tracker = new Map<
    string,
    {
      playerName: string;
      teamId: string;
      yellowCards: number;
      redCards: number;
      yellowsByMatch: Map<string, number>;
    }
  >();

  for (const ev of events) {
    if (!ev.teamId || !ev.playerName) continue;
    if (ev.type !== 'yellow_card' && ev.type !== 'red_card') continue;
    const clean = ev.playerName.trim();
    if (!clean) continue;

    const key = `${ev.teamId}::${clean.toLowerCase()}`;
    let entry = tracker.get(key);
    if (!entry) {
      entry = {
        playerName: clean,
        teamId: ev.teamId,
        yellowCards: 0,
        redCards: 0,
        yellowsByMatch: new Map(),
      };
      tracker.set(key, entry);
    }

    if (ev.type === 'yellow_card') {
      entry.yellowCards += 1;
      const mid = ev.matchId || 'default';
      entry.yellowsByMatch.set(mid, (entry.yellowsByMatch.get(mid) ?? 0) + 1);
    } else if (ev.type === 'red_card') {
      entry.redCards += 1;
    }
  }

  const suspended: SuspensionRow[] = [];
  for (const entry of tracker.values()) {
    const team = teamMap.get(entry.teamId);
    if (!team) continue;

    const secondYellowSentOff = Array.from(entry.yellowsByMatch.values()).some((c) => c >= 2);
    const accumulated = entry.yellowCards >= yellowLimit;
    const hasRed = entry.redCards > 0;

    if (!hasRed && !secondYellowSentOff && !accumulated) continue;

    const reason = hasRed
      ? `Direct Red Card (${entry.redCards})`
      : secondYellowSentOff
        ? '2nd Yellow Card (Sent Off)'
        : `Accumulated Yellow Cards (${entry.yellowCards}/${yellowLimit})`;

    suspended.push({
      playerName: entry.playerName,
      teamId: team.id,
      teamName: team.name,
      shortCode: team.shortCode,
      yellowCards: entry.yellowCards,
      redCards: entry.redCards + (secondYellowSentOff ? 1 : 0),
      secondYellowSentOff,
      reason,
    });
  }

  return suspended.sort(
    (a, b) => b.redCards - a.redCards || b.yellowCards - a.yellowCards || a.playerName.localeCompare(b.playerName),
  );
}
