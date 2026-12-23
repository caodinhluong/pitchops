export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001'
).replace(/\/$/, '');

export type UserRole = 'spectator' | 'referee' | 'organizer';

const ROLE_ORDER: Record<UserRole, number> = {
  spectator: 1,
  referee: 2,
  organizer: 3,
};

export function canRole(role: UserRole | undefined, minRole: UserRole): boolean {
  if (!role) return false;
  return ROLE_ORDER[role] >= ROLE_ORDER[minRole];
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

const ACCESS_KEY = 'pitchops_access_token';
const REFRESH_KEY = 'pitchops_refresh_token';

export const tokenStore = {
  getAccess: () => (typeof window !== 'undefined' ? localStorage.getItem(ACCESS_KEY) : null),
  getRefresh: () => (typeof window !== 'undefined' ? localStorage.getItem(REFRESH_KEY) : null),
  set: (access: string, refresh: string) => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(ACCESS_KEY, access);
    localStorage.setItem(REFRESH_KEY, refresh);
  },
  clear: () => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export interface PlayerItem {
  id: string;
  teamId: string;
  name: string;
  jerseyNumber: number;
  position: string;
}

export interface TournamentSummary {
  id: string;
  name: string;
  slug: string;
  sport: string;
  format: string;
  status: string;
  legs: number;
  thirdPlaceMatch: boolean;
  yellowCardSuspensionLimit: number;
  pitches: string[];
  matchDurationMin: number;
  breakMin: number;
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
  players?: PlayerItem[];
}

export interface MatchEventItem {
  id: string;
  teamId: string | null;
  type: string;
  playerName: string | null;
  assistPlayerName?: string | null;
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
  winnerTeam?: TeamItem | null;
  homeScore: number;
  awayScore: number;
  homePenaltyScore?: number | null;
  awayPenaltyScore?: number | null;
  homeYellowCards: number;
  awayYellowCards: number;
  homeRedCards: number;
  awayRedCards: number;
  status: 'scheduled' | 'live' | 'halftime' | 'penalties' | 'finished';
  pitch: string | null;
  scheduledAt: string | null;
  isThirdPlace?: boolean;
  nextMatchId: string | null;
  nextSlot: 'home' | 'away' | null;
  loserNextMatchId?: string | null;
  loserNextSlot?: 'home' | 'away' | null;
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
  assists: number;
  yellowCards: number;
  redCards: number;
  goalContributions: number;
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

export interface AuditLogItem {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface TournamentView {
  tournament: {
    id: string;
    name: string;
    slug: string;
    sport: string;
    format: string;
    status: string;
    legs: number;
    thirdPlaceMatch: boolean;
    yellowCardSuspensionLimit: number;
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
  suspensions: SuspensionRow[];
  matches: MatchItem[];
  knockoutMatches: MatchItem[];
  championTeam: TeamItem | null;
  spectatorsOnline: number;
  canAdvanceKnockout: boolean;
}

async function req<T>(path: string, init?: RequestInit, retryRefresh = true): Promise<T> {
  const token = tokenStore.getAccess();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (res.status === 401 && retryRefresh && tokenStore.getRefresh()) {
    try {
      const ref = await fetch(`${API_BASE}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokenStore.getRefresh() }),
      });
      if (ref.ok) {
        const refreshed = (await ref.json()) as AuthResponse;
        tokenStore.set(refreshed.accessToken, refreshed.refreshToken);
        return req<T>(path, init, false);
      }
      tokenStore.clear();
    } catch {
      tokenStore.clear();
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof (data as { message?: unknown }).message === 'string'
        ? (data as { message: string }).message
        : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    req<AuthResponse>(
      '/v1/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      false,
    ),
  register: (name: string, email: string, password: string) =>
    req<AuthResponse>(
      '/v1/auth/register',
      { method: 'POST', body: JSON.stringify({ name, email, password }) },
      false,
    ),
  me: () => req<{ user: AuthUser }>('/v1/auth/me'),
  listAuditLogs: (limit = 30) => req<{ logs: AuditLogItem[] }>(`/v1/audit-logs?limit=${limit}`),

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
    req<{ match: MatchItem; autoRedCardPlayers?: string[] }>(`/v1/matches/${matchId}/events`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  undoEvent: (matchId: string, eventId: string) =>
    req<{ undoneEventId: string; match: MatchItem }>(`/v1/matches/${matchId}/events/${eventId}`, {
      method: 'DELETE',
    }),
  rescheduleMatch: (matchId: string, payload: { pitch: string; scheduledAt: string }) =>
    req<{ match: MatchItem }>(`/v1/matches/${matchId}/schedule`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  addPlayer: (
    tournamentId: string,
    teamId: string,
    payload: { name: string; jerseyNumber: number; position: string },
  ) =>
    req<{ player: PlayerItem }>(`/v1/tournaments/${tournamentId}/teams/${teamId}/players`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removePlayer: (playerId: string) =>
    req<{ deleted: boolean }>(`/v1/players/${playerId}`, { method: 'DELETE' }),

  calendarUrl: (idOrSlug: string) => `${API_BASE}/v1/tournaments/${idOrSlug}/calendar.ics`,
  standingsCsvUrl: (idOrSlug: string) => `${API_BASE}/v1/tournaments/${idOrSlug}/standings.csv`,
};
