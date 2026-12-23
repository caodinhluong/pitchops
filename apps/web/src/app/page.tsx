'use client';

import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Calendar,
  CalendarDays,
  Download,
  Eye,
  FileSpreadsheet,
  GitBranch,
  Image as ImageIcon,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  Radio,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import {
  API_BASE,
  api,
  canRole,
  tokenStore,
  type AuditLogItem,
  type AuthUser,
  type MatchItem,
  type TournamentSummary,
  type TournamentView,
} from '@/lib/api';
import { AuthModal } from '@/components/AuthModal';
import { KnockoutBracket } from '@/components/KnockoutBracket';
import { MatchOperatorModal } from '@/components/MatchOperatorModal';
import { PitchScheduleBoard } from '@/components/PitchScheduleBoard';
import { PosterStudio } from '@/components/PosterStudio';
import { RostersDisciplineView } from '@/components/RostersDisciplineView';
import { TournamentWizardModal } from '@/components/TournamentWizardModal';

type Tab = 'standings' | 'pitches' | 'bracket' | 'rosters' | 'poster';

export default function PitchOpsHome() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  const [tournaments, setTournaments] = useState<TournamentSummary[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [view, setView] = useState<TournamentView | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [tab, setTab] = useState<Tab>('standings');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedMatch, setSelectedMatch] = useState<MatchItem | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [spectators, setSpectators] = useState(0);
  const [posterNonce, setPosterNonce] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tok = tokenStore.getAccess();
    if (!tok) return;
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        tokenStore.clear();
        setUser(null);
      });
  }, []);

  const loadList = useCallback(async () => {
    try {
      const res = await api.listTournaments();
      setTournaments(res.tournaments);
      if (res.tournaments.length > 0) {
        setActiveId((prev) =>
          prev && res.tournaments.some((t) => t.id === prev) ? prev : res.tournaments[0]!.id,
        );
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot reach PitchOps API');
    }
  }, []);

  const loadView = useCallback(async (id: string) => {
    if (!id) return;
    const data = await api.getTournament(id);
    setView(data);
    setSpectators((prev) => Math.max(prev, data.spectatorsOnline ?? 0));
    setSelectedMatch((prev) =>
      prev ? data.matches.find((m) => m.id === prev.id) || null : null,
    );
    setPosterNonce((n) => n + 1);
  }, []);

  const loadAudit = useCallback(async () => {
    if (!canRole(user?.role, 'organizer')) {
      setAuditLogs([]);
      return;
    }
    try {
      const res = await api.listAuditLogs(12);
      setAuditLogs(res.logs);
    } catch {
      setAuditLogs([]);
    }
  }, [user]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (activeId) void loadView(activeId);
  }, [activeId, loadView]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit, posterNonce]);

  // Realtime Socket.IO subscription via Redis Pub/Sub room + spectator presence
  useEffect(() => {
    if (!activeId) return;
    const socket: Socket = io(`${API_BASE}/live`, { transports: ['websocket', 'polling'] });
    socket.on('connect', () => {
      setWsConnected(true);
      socket.emit('tournament:join', { tournamentId: activeId });
    });
    socket.on('disconnect', () => setWsConnected(false));
    socket.on('presence:updated', (payload: { spectators?: number }) => {
      if (typeof payload?.spectators === 'number') setSpectators(payload.spectators);
    });

    const refresh = () => {
      void loadView(activeId);
      void loadList();
    };
    socket.on('match:updated', refresh);
    socket.on('standings:updated', refresh);
    socket.on('bracket:updated', refresh);
    socket.on('schedule:updated', refresh);

    return () => {
      socket.emit('tournament:leave', { tournamentId: activeId });
      socket.disconnect();
    };
  }, [activeId, loadView, loadList]);

  const canOrganize = canRole(user?.role, 'organizer');

  const handleAdvanceKnockout = async () => {
    if (!view || !canOrganize) return;
    try {
      await api.advanceKnockout(view.tournament.id);
      await loadView(view.tournament.id);
      setTab('bracket');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate knockout bracket');
    }
  };

  const handleLogout = () => {
    tokenStore.clear();
    setUser(null);
    setAuditLogs([]);
  };

  const filteredMatches = (view?.matches || []).filter((m) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'live') return ['live', 'halftime', 'penalties'].includes(m.status);
    return m.status === statusFilter;
  });

  const tabs = [
    { id: 'standings', label: 'Standings & Fixtures', icon: Calendar },
    { id: 'pitches', label: 'Pitch Schedule Board', icon: MapPin },
    { id: 'bracket', label: 'SVG Knockout Bracket', icon: GitBranch },
    { id: 'rosters', label: 'Rosters & Discipline', icon: Users },
    { id: 'poster', label: 'Poster Studio (PNG)', icon: ImageIcon },
  ] as const;

  return (
    <div className="min-h-screen bg-[#060b12] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#060b12]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
              <Trophy className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tracking-tight text-white">PitchOps</span>
                <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  v2.0
                </span>
                <div
                  data-testid="live-ws-badge"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                    wsConnected
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  <Radio className={`h-2.5 w-2.5 ${wsConnected ? 'animate-pulse' : ''}`} />
                  {wsConnected ? 'Live WS' : 'Offline'}
                  {wsConnected && spectators > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-slate-300 ml-1">
                      <Eye className="h-2.5 w-2.5" /> {spectators}
                    </span>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Tournament Engine · FIFA H2H &amp; Event-Sourced Ledger · Socket.IO Redis
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tournaments.length > 0 && (
              <select
                aria-label="Select tournament"
                value={activeId}
                onChange={(e) => setActiveId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                {tournaments.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.teamCount} teams)
                  </option>
                ))}
              </select>
            )}

            {canOrganize && (
              <button
                type="button"
                onClick={() => setWizardOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <Plus className="h-3.5 w-3.5" /> New Cup
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span className="font-medium text-slate-200">{user.name}</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
                  {user.role}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="text-slate-400 hover:text-rose-300"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <LogIn className="h-3.5 w-3.5" /> Staff Sign-In
              </button>
            )}
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 overflow-x-auto px-5 border-t border-slate-800/60">
          <div className="flex items-center gap-1">
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
                    active
                      ? 'border-emerald-400 text-emerald-300'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {view && (
            <div className="hidden md:flex items-center gap-2 py-1.5">
              <a
                href={api.calendarUrl(view.tournament.slug)}
                download={`${view.tournament.slug}.ics`}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
              >
                <CalendarDays className="h-3 w-3 text-emerald-400" /> .ICS Calendar
              </a>
              <a
                href={api.standingsCsvUrl(view.tournament.slug)}
                download={`${view.tournament.slug}-standings.csv`}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
              >
                <FileSpreadsheet className="h-3 w-3 text-sky-400" /> CSV
              </a>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-6 space-y-6">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {view && tab === 'standings' && (
          <>
            {view.canAdvanceKnockout && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-5 py-4">
                <div className="flex items-center gap-3">
                  <Sparkles className="h-5 w-5 text-emerald-400" />
                  <div>
                    <div className="text-sm font-semibold text-emerald-100">
                      Group Stage Completed! Ready for Cross-Seeded Knockout Stage
                    </div>
                    <p className="text-xs text-emerald-300/80">
                      Automatically pairs 1A vs 2B and 1B vs 2A using FIFA H2H + Fair-Play standings
                      {view.tournament.thirdPlaceMatch ? ' + 3rd Place Playoff' : ''}.
                    </p>
                  </div>
                </div>
                {canOrganize ? (
                  <button
                    type="button"
                    onClick={() => void handleAdvanceKnockout()}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Generate Knockout Bracket &rarr;
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded-lg border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-200"
                  >
                    Sign in as Organizer to Advance
                  </button>
                )}
              </div>
            )}

            {/* Standings Tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {Object.entries(view.standingsByGroup).map(([group, rows]) => (
                <div
                  key={group}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                    <span className="text-sm font-semibold text-white">
                      {group === 'League' ? 'League Standings' : `Group ${group}`}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      Pts → Recursive H2H → GD → GF → Fair-Play
                    </span>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950/60 font-mono text-[10px] uppercase text-slate-400">
                      <tr>
                        <th className="px-4 py-2">#</th>
                        <th className="px-2 py-2">Team</th>
                        <th className="px-2 py-2 text-center">P</th>
                        <th className="px-2 py-2 text-center">W-D-L</th>
                        <th className="px-2 py-2 text-center">GD</th>
                        <th className="px-2 py-2 text-center">Form</th>
                        <th className="px-4 py-2 text-right">Pts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {rows.map((r) => (
                        <tr key={r.teamId} className="hover:bg-slate-800/30">
                          <td className="px-4 py-2.5 font-mono font-bold text-slate-400">
                            <span className={r.rank <= 2 ? 'text-emerald-400' : ''}>{r.rank}</span>
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: r.color }}
                              />
                              <span className="font-medium text-slate-100">{r.teamName}</span>
                              {r.tieBreakerNote && (
                                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9px] text-sky-300">
                                  {r.tieBreakerNote}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-center font-mono text-slate-300">{r.played}</td>
                          <td className="px-2 py-2.5 text-center font-mono text-slate-400">
                            {r.won}-{r.drawn}-{r.lost}
                          </td>
                          <td className="px-2 py-2.5 text-center font-mono text-slate-300">
                            {r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference}
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex justify-center gap-0.5">
                              {r.form.map((f, idx) => (
                                <span
                                  key={idx}
                                  className={`h-4 w-4 rounded text-[9px] font-mono font-bold flex items-center justify-center ${
                                    f === 'W'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : f === 'D'
                                        ? 'bg-slate-700 text-slate-300'
                                        : 'bg-rose-500/20 text-rose-300'
                                  }`}
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-400">
                            {r.points}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>

            {/* Fixtures + Sidebar (Top Scorers + Organizer Audit Trail) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
                  <h3 className="text-sm font-semibold text-white">
                    Fixtures &amp; Live Match Center
                  </h3>
                  <div className="flex items-center gap-1">
                    {['all', 'live', 'scheduled', 'finished'].map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setStatusFilter(f)}
                        className={`rounded-md px-2 py-1 text-[11px] font-mono uppercase ${
                          statusFilter === f
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="divide-y divide-slate-800/70">
                  {filteredMatches.map((m) => (
                    <div
                      key={m.id}
                      data-testid={`fixture-row-${m.id}`}
                      onClick={() => setSelectedMatch(m)}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-slate-800/40 cursor-pointer"
                    >
                      <div className="min-w-[140px]">
                        <div className="font-mono text-[11px] text-slate-400">{m.label}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {m.pitch || 'Pitch'} ·{' '}
                          {m.scheduledAt
                            ? new Date(m.scheduledAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : ''}
                        </div>
                      </div>

                      <div className="flex flex-1 items-center justify-center gap-3 text-xs font-semibold">
                        <span className="w-36 text-right text-slate-100 truncate">
                          {m.homeTeam?.name || 'TBD'}
                        </span>
                        <span
                          className={`rounded-md px-2.5 py-1 font-mono text-sm font-bold ${
                            ['live', 'halftime', 'penalties'].includes(m.status)
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                              : m.status === 'finished'
                                ? 'bg-slate-800 text-emerald-300'
                                : 'bg-slate-900 text-slate-400 border border-slate-800'
                          }`}
                        >
                          {m.status === 'scheduled' ? 'vs' : `${m.homeScore} - ${m.awayScore}`}
                          {typeof m.homePenaltyScore === 'number' &&
                            ` (${m.homePenaltyScore}-${m.awayPenaltyScore})`}
                        </span>
                        <span className="w-36 text-left text-slate-100 truncate">
                          {m.awayTeam?.name || 'TBD'}
                        </span>
                      </div>

                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
                          ['live', 'halftime', 'penalties'].includes(m.status)
                            ? 'bg-rose-500/20 text-rose-300'
                            : m.status === 'finished'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-4 space-y-5">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                  <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3 text-sm font-semibold text-white">
                    <Users className="h-4 w-4 text-amber-400" />
                    Golden Boot Leaderboard
                  </div>
                  <div className="divide-y divide-slate-800/70">
                    {view.topScorers.length === 0 ? (
                      <div className="p-5 text-xs text-slate-500">No goal scorers recorded yet.</div>
                    ) : (
                      view.topScorers.slice(0, 8).map((s, idx) => (
                        <div
                          key={`${s.teamId}-${s.playerName}`}
                          className="flex items-center justify-between px-4 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-slate-500 w-4">{idx + 1}.</span>
                            <div>
                              <div className="font-medium text-slate-100">{s.playerName}</div>
                              <div className="text-[10px] text-slate-400">{s.teamName}</div>
                            </div>
                          </div>
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono font-bold text-amber-300">
                            {s.goals}G · {s.assists}A
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {canOrganize && auditLogs.length > 0 && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                    <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">
                      <span>Organizer Audit Trail</span>
                      <Download className="h-3.5 w-3.5 text-slate-500" />
                    </div>
                    <div className="divide-y divide-slate-800/60 max-h-56 overflow-y-auto">
                      {auditLogs.map((log) => (
                        <div key={log.id} className="px-4 py-2 text-[11px]">
                          <div className="flex justify-between">
                            <span className="font-mono text-emerald-300">{log.action}</span>
                            <span className="text-slate-500">
                              {new Date(log.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div className="text-slate-400 truncate">{log.actorEmail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {view && tab === 'pitches' && (
          <PitchScheduleBoard
            pitches={view.tournament.pitches}
            matches={view.matches}
            userRole={user?.role}
            onSelectMatch={(m) => setSelectedMatch(m)}
            onRescheduled={() => {
              if (activeId) void loadView(activeId);
            }}
          />
        )}

        {view && tab === 'bracket' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Interactive SVG Knockout Bracket (Penalties + 3rd Place Playoff + Champion)
              </h2>
              {view.canAdvanceKnockout && canOrganize && (
                <button
                  type="button"
                  onClick={() => void handleAdvanceKnockout()}
                  className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950"
                >
                  Generate Knockout Bracket
                </button>
              )}
            </div>
            <KnockoutBracket
              matches={view.knockoutMatches}
              championTeam={view.championTeam}
              onSelectMatch={(m) => setSelectedMatch(m)}
            />
          </div>
        )}

        {view && tab === 'rosters' && (
          <RostersDisciplineView
            tournamentId={view.tournament.id}
            teams={view.teams}
            topScorers={view.topScorers}
            suspensions={view.suspensions}
            userRole={user?.role}
            onUpdated={() => {
              if (activeId) void loadView(activeId);
            }}
          />
        )}

        {view && tab === 'poster' && (
          <PosterStudio
            slug={view.tournament.slug}
            matches={view.matches}
            posterNonce={posterNonce}
          />
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => setUser(u)}
      />

      <TournamentWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onCreated={(id) => {
          void loadList();
          setActiveId(id);
        }}
      />

      <MatchOperatorModal
        match={selectedMatch}
        teams={view?.teams || []}
        userRole={user?.role}
        onRequireLogin={() => setAuthModalOpen(true)}
        onClose={() => setSelectedMatch(null)}
        onUpdated={() => {
          if (activeId) void loadView(activeId);
        }}
      />
    </div>
  );
}
