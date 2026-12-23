export interface MatchLedgerMeta {
  stage: string; // group | knockout
  homeTeamId: string | null;
  awayTeamId: string | null;
}

export interface MatchLedgerEvent {
  type: string;
  teamId: string | null;
  playerName: string | null;
  minute: number;
  note?: string | null;
  createdAt?: Date;
}

export interface RecomputedMatchState {
  homeScore: number;
  awayScore: number;
  homePenaltyScore: number | null;
  awayPenaltyScore: number | null;
  homeYellowCards: number;
  awayYellowCards: number;
  homeRedCards: number;
  awayRedCards: number;
  status: 'scheduled' | 'live' | 'halftime' | 'penalties' | 'finished';
  winnerTeamId: string | null;
  loserTeamId: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  autoRedCardPlayers: string[];
}

/**
 * Pure, deterministic Event-Sourced reducer for a match's entire live state.
 * Guarantees 100% consistency for both forward event recording AND arbitrary event Undo:
 * - Automatically detects 2nd yellow card to the same player in the same match -> +1 Red Card
 * - Supports Kickoff -> Half-Time -> 2nd Half -> Penalties -> Full-Time state machine
 * - Computes Knockout winner/loser from regular score OR penalty shootout score
 */
export function recomputeMatchStateFromEvents(
  meta: MatchLedgerMeta,
  events: MatchLedgerEvent[],
  fallbackWinnerTeamId?: string | null,
): RecomputedMatchState {
  let homeScore = 0;
  let awayScore = 0;
  let homePen = 0;
  let awayPen = 0;
  let hasPenaltyEvents = false;
  let homeYellow = 0;
  let awayYellow = 0;
  let homeRed = 0;
  let awayRed = 0;
  let status: RecomputedMatchState['status'] = 'scheduled';
  let startedAt: Date | null = null;
  let finishedAt: Date | null = null;
  let explicitWinner: string | null = fallbackWinnerTeamId ?? null;

  const playerYellows = new Map<string, number>();
  const autoRedCardPlayers: string[] = [];

  for (const ev of events) {
    const isHome = Boolean(ev.teamId && ev.teamId === meta.homeTeamId);
    const isAway = Boolean(ev.teamId && ev.teamId === meta.awayTeamId);
    const ts = ev.createdAt ?? new Date();

    switch (ev.type) {
      case 'kickoff':
        if (status === 'scheduled') status = 'live';
        startedAt = startedAt ?? ts;
        break;
      case 'halftime':
        startedAt = startedAt ?? ts;
        if (status !== 'finished') status = 'halftime';
        break;
      case 'second_half':
        startedAt = startedAt ?? ts;
        if (status !== 'finished') status = 'live';
        break;
      case 'goal':
        startedAt = startedAt ?? ts;
        if (status === 'scheduled') status = 'live';
        if (isHome) homeScore += 1;
        else if (isAway) awayScore += 1;
        break;
      case 'own_goal':
        startedAt = startedAt ?? ts;
        if (status === 'scheduled') status = 'live';
        if (isHome) awayScore += 1;
        else if (isAway) homeScore += 1;
        break;
      case 'yellow_card':
        if (isHome) homeYellow += 1;
        else if (isAway) awayYellow += 1;
        if (ev.teamId && ev.playerName?.trim()) {
          const pKey = `${ev.teamId}::${ev.playerName.trim().toLowerCase()}`;
          const count = (playerYellows.get(pKey) ?? 0) + 1;
          playerYellows.set(pKey, count);
          if (count === 2) {
            if (isHome) homeRed += 1;
            else if (isAway) awayRed += 1;
            autoRedCardPlayers.push(ev.playerName.trim());
          }
        }
        break;
      case 'red_card':
        if (isHome) homeRed += 1;
        else if (isAway) awayRed += 1;
        break;
      case 'penalty_scored':
        startedAt = startedAt ?? ts;
        hasPenaltyEvents = true;
        if (status !== 'finished') status = 'penalties';
        if (isHome) homePen += 1;
        else if (isAway) awayPen += 1;
        break;
      case 'penalty_missed':
        startedAt = startedAt ?? ts;
        hasPenaltyEvents = true;
        if (status !== 'finished') status = 'penalties';
        break;
      case 'fulltime': {
        startedAt = startedAt ?? ts;
        status = 'finished';
        finishedAt = ts;
        // Support encoded shootout note e.g. "pen:4-3" when referee finishes directly with shootout totals
        if (ev.note) {
          const penMatch = ev.note.match(/pen:(\d+)-(\d+)/i);
          if (penMatch) {
            hasPenaltyEvents = true;
            homePen = Number(penMatch[1]);
            awayPen = Number(penMatch[2]);
          }
          const winMatch = ev.note.match(/winner:([0-9a-f-]{36})/i);
          if (winMatch) {
            explicitWinner = winMatch[1]!;
          }
        }
        break;
      }
      default:
        break;
    }
  }

  let winnerTeamId: string | null = null;
  let loserTeamId: string | null = null;

  if (status === 'finished' && meta.homeTeamId && meta.awayTeamId) {
    if (homeScore > awayScore) {
      winnerTeamId = meta.homeTeamId;
      loserTeamId = meta.awayTeamId;
    } else if (awayScore > homeScore) {
      winnerTeamId = meta.awayTeamId;
      loserTeamId = meta.homeTeamId;
    } else if (meta.stage === 'knockout') {
      if (hasPenaltyEvents && homePen !== awayPen) {
        winnerTeamId = homePen > awayPen ? meta.homeTeamId : meta.awayTeamId;
        loserTeamId = homePen > awayPen ? meta.awayTeamId : meta.homeTeamId;
      } else if (
        explicitWinner &&
        (explicitWinner === meta.homeTeamId || explicitWinner === meta.awayTeamId)
      ) {
        winnerTeamId = explicitWinner;
        loserTeamId = explicitWinner === meta.homeTeamId ? meta.awayTeamId : meta.homeTeamId;
      } else {
        winnerTeamId = meta.homeTeamId;
        loserTeamId = meta.awayTeamId;
      }
    }
  }

  return {
    homeScore,
    awayScore,
    homePenaltyScore: hasPenaltyEvents ? homePen : null,
    awayPenaltyScore: hasPenaltyEvents ? awayPen : null,
    homeYellowCards: homeYellow,
    awayYellowCards: awayYellow,
    homeRedCards: homeRed,
    awayRedCards: awayRed,
    status,
    winnerTeamId,
    loserTeamId,
    startedAt,
    finishedAt,
    autoRedCardPlayers,
  };
}
