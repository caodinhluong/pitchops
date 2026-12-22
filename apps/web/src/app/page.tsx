'use client';

import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Calendar,
  Download,
  GitBranch,
  Image as ImageIcon,
  Plus,
  Radio,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import {
  API_BASE,
  api,
  type MatchItem,
  type TournamentSummary,
  type TournamentView,
} from '@/lib/api';
import { KnockoutBracket } from '@/components/KnockoutBracket';
import { MatchOperatorModal } from '@/components/MatchOperatorModal';

type Tab = 'standings' | 'bracket' | 'poster';

export default function PitchOpsHome() {
  const [tournaments, setTournaments] = useState<TournamentSummary[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [view, setView] = useState<TournamentView | null>(null);
  const [tab, setTab] = useState<Tab>('standings');
  const [selectedMatch, setSelectedMatch] = useState<MatchItem | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newFormat, setNewFormat] = useState<'group_knockout' | 'round_robin' | 'knockout'>('group_knockout');
  const [newTeamsText, setNewTeamsText] = useState(
    'FC Alpha, Beta United, Gamma City, Delta Strikers, Omega FC, Sigma Rovers',
  );
  const [posterNonce, setPosterNonce] = useState(1);
  const [error, setError] = useState<string | null>(null);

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
    setSelectedMatch((prev) =>
      prev ? data.matches.find((m) => m.id === prev.id) || null : null,
    );
    setPosterNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (activeId) void loadView(activeId);
  }, [activeId, loadView]);

  // Realtime Socket.IO subscription via Redis Pub/Sub room
  useEffect(() => {
    if (!activeId) return;
    const socket: Socket = io(`${API_BASE}/live`, { transports: ['websocket', 'polling'] });
    socket.on('connect', () => {
      setWsConnected(true);
      socket.emit('tournament:join', { tournamentId: activeId });
    });
    socket.on('disconnect', () => setWsConnected(false));

    const refresh = () => {
      void loadView(activeId);
      void loadList();
    };
    socket.on('match:updated', refresh);
    socket.on('standings:updated', refresh);
    socket.on('bracket:updated', refresh);

    return () => {
      socket.emit('tournament:leave', { tournamentId: activeId });
      socket.disconnect();
    };
  }, [activeId, loadView, loadList]);

  const handleAdvanceKnockout = async () => {
    if (!view) return;
    await api.advanceKnockout(view.tournament.id);
    await loadView(view.tournament.id);
    setTab('bracket');
  };

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    const teamNames = newTeamsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (teamNames.length < 2) return;
    const res = await api.createTournament({
      name: newName.trim(),
      format: newFormat,
      sport: 'football',
      pitches: ['Pitch A', 'Pitch B'],
      teams: teamNames.map((name) => ({ name })),
    });
    setCreating(false);
    setNewName('');
    await loadList();
    setActiveId(res.tournament.id);
  };

  return (
    <div className="min-h-screen bg-[#060b12] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#060b12]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
              <Trophy className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tracking-tight text-white">PitchOps</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  NestJS + Socket.IO Redis
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Tournament Scheduler, FIFA H2H Standings &amp; Realtime Match Center
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {tournaments.length > 0 && (
              <select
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
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" /> New Cup
            </button>
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] ${
                wsConnected
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <Radio className="h-3 w-3" />
              {wsConnected ? 'Live WS' : 'Offline'}
            </div>
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl items-center gap-1 px-5 border-t border-slate-800/60">
          {[
            { id: 'standings', label: 'Standings & Pitch Schedule', icon: Calendar },
            { id: 'bracket', label: 'SVG Knockout Bracket', icon: GitBranch },
            { id: 'poster', label: 'Shareable Matchday Poster (PNG)', icon: ImageIcon },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as Tab)}
                className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium ${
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
      </header>

      <main className="mx-auto max-w-7xl px-5 py-6 space-y-6">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {creating && (
          <form
            onSubmit={(e) => void handleCreateTournament(e)}
            className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-3"
          >
            <div className="text-sm font-semibold text-white">
              Create &amp; Auto-Schedule New Tournament (Berger Circle + Pitch Constraint Solver)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Tournament name (e.g. Summer Pickleball Open)"
                className="md:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <select
                value={newFormat}
                onChange={(e) => setNewFormat(e.target.value as typeof newFormat)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                <option value="group_knockout">Group Stage + Knockout</option>
                <option value="round_robin">Pure Round-Robin League</option>
                <option value="knockout">Direct Knockout Bracket</option>
              </select>
            </div>
            <textarea
              value={newTeamsText}
              onChange={(e) => setNewTeamsText(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
              placeholder="Comma-separated team names..."
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Generate Conflict-Free Schedule
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
            </div>
          </form>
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
                      Automatically pairs 1A vs 2B and 1B vs 2A using FIFA Head-to-Head + Fair-Play standings.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAdvanceKnockout()}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Generate Knockout Bracket &rarr;
                </button>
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
                      Tie-break: Pts → H2H → GD → GF → Fair-Play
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
                        <th className="px-2 py-2 text-center">FP</th>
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
                          <td className="px-2 py-2.5 text-center font-mono text-slate-400">
                            {r.fairPlayPoints}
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

            {/* Fixtures + Top Scorers */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
                  <h3 className="text-sm font-semibold text-white">
                    Fixtures &amp; Live Match Center (Click any match to operate live)
                  </h3>
                  <span className="font-mono text-xs text-slate-400">{view.matches.length} matches</span>
                </div>
                <div className="divide-y divide-slate-800/70">
                  {view.matches.map((m) => (
                    <div
                      key={m.id}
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
                            m.status === 'live'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                              : m.status === 'finished'
                                ? 'bg-slate-800 text-emerald-300'
                                : 'bg-slate-900 text-slate-400 border border-slate-800'
                          }`}
                        >
                          {m.status === 'scheduled' ? 'vs' : `${m.homeScore} - ${m.awayScore}`}
                        </span>
                        <span className="w-36 text-left text-slate-100 truncate">
                          {m.awayTeam?.name || 'TBD'}
                        </span>
                      </div>

                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
                          m.status === 'live'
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

              <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden h-fit">
                <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3 text-sm font-semibold text-white">
                  <Users className="h-4 w-4 text-amber-400" />
                  Golden Boot Leaderboard
                </div>
                <div className="divide-y divide-slate-800/70">
                  {view.topScorers.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">No goal scorers recorded yet.</div>
                  ) : (
                    view.topScorers.map((s, idx) => (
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
                          {s.goals} goals
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {view && tab === 'bracket' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Interactive SVG Knockout Bracket (Winners auto-advance on Full-Time)
              </h2>
              {view.canAdvanceKnockout && (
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
              onSelectMatch={(m) => setSelectedMatch(m)}
            />
          </div>
        )}

        {view && tab === 'poster' && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Dynamic Shareable Matchday Poster (1200×630 PNG via Next.js Satori)
                </h2>
                <p className="text-xs text-slate-400">
                  Auto-updates with live scores, FIFA standings, and Golden Boot leaders — ready for Facebook/Zalo sharing.
                </p>
              </div>
              <a
                href={`/api/poster/${view.tournament.slug}?v=${posterNonce}`}
                download={`${view.tournament.slug}-poster.png`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" /> Download PNG
              </a>
            </div>
            <img
              src={`/api/poster/${view.tournament.slug}?v=${posterNonce}`}
              alt="Dynamic Matchday Poster"
              className="w-full rounded-xl border border-slate-700 shadow-2xl"
            />
          </div>
        )}
      </main>

      <MatchOperatorModal
        match={selectedMatch}
        onClose={() => setSelectedMatch(null)}
        onUpdated={() => {
          if (activeId) void loadView(activeId);
        }}
      />
    </div>
  );
}
