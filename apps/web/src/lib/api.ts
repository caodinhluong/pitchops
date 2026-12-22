export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001'
).replace(/\/$/, '');

export interface TournamentSummary {
  id: string;
  name: string;
  slug: string;
  sport: string;
  format: string;
  status: string;
  pitches: string[];
  teamCount: number;
  matchCount: number;
  liveCount: number;
  finishedCount: number;
}

export interface TeamItem {
  id: string;
  name: string;
  shortCode: string;
  color: string;
  groupName: string | null;
  seed: number;
}

export interface MatchEventItem {
  id: string;
  teamId: string | null;
  type: string;
  playerName: string | null;
  minute: number;
  note: string | null;
  createdAt: string;
}

export interface MatchItem {
  id: string;
  tournamentId: string;
  stage: 'group' | 'knockout';
  groupName: string | null;
  roundNumber: number;
  matchOrder: number;
  label: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeTeam: TeamItem | null;
  awayTeam: TeamItem | null;
  winnerTeamId: string | null;
  homeScore: number;
  awayScore: number;
  homeYellowCards: number;
  awayYellowCards: number;
  homeRedCards: number;
  awayRedCards: number;
  status: 'scheduled' | 'live' | 'finished';
  pitch: string | null;
  scheduledAt: string | null;
  nextMatchId: string | null;
  nextSlot: 'home' | 'away' | null;
  events: MatchEventItem[];
}

export interface StandingRow {
  rank: number;
  teamId: string;
  teamName: string;
  shortCode: string;
  color: string;
  groupName: string | null;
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
  fairPlayPoints: number;
  form: Array<'W' | 'D' | 'L'>;
  tieBreakerNote?: string;
}

export interface TopScorerRow {
  playerName: string;
  teamId: string;
  teamName: string;
  shortCode: string;
  goals: number;
}

export interface TournamentView {
  tournament: {
    id: string;
    name: string;
    slug: string;
    sport: string;
    format: string;
    status: string;
    pitches: string[];
    matchDurationMin: number;
    breakMin: number;
    winPoints: number;
    drawPoints: number;
    startDate: string;
  };
  teams: TeamItem[];
  standingsByGroup: Record<string, StandingRow[]>;
  topScorers: TopScorerRow[];
  matches: MatchItem[];
  knockoutMatches: MatchItem[];
  canAdvanceKnockout: boolean;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { message?: string }).message || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  listTournaments: () => req<{ tournaments: TournamentSummary[] }>('/v1/tournaments'),
  getTournament: (idOrSlug: string) => req<TournamentView>(`/v1/tournaments/${idOrSlug}`),
  createTournament: (payload: Record<string, unknown>) =>
    req<{ tournament: { id: string; slug: string } }>('/v1/tournaments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  advanceKnockout: (tournamentId: string) =>
    req<TournamentView>(`/v1/tournaments/${tournamentId}/advance-knockout`, {
      method: 'POST',
    }),
  recordEvent: (matchId: string, payload: Record<string, unknown>) =>
    req<{ match: MatchItem }>(`/v1/matches/${matchId}/events`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
