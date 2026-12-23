'use client';

import { useState } from 'react';
import {
  Flag,
  Lock,
  PauseCircle,
  Play,
  PlusCircle,
  RotateCcw,
  ShieldAlert,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import { api, canRole, type MatchItem, type TeamItem, type UserRole } from '@/lib/api';

interface Props {
  match: MatchItem | null;
  teams: TeamItem[];
  userRole?: UserRole;
  onRequireLogin: () => void;
  onClose: () => void;
  onUpdated: () => void;
}

export function MatchOperatorModal({
  match,
  teams,
  userRole,
  onRequireLogin,
  onClose,
  onUpdated,
}: Props) {
  const [playerName, setPlayerName] = useState('');
  const [assistName, setAssistName] = useState('');
  const [minute, setMinute] = useState(25);
  const [homePen, setHomePen] = useState(4);
  const [awayPen, setAwayPen] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!match) return null;

  const canOperate = canRole(userRole, 'referee');
  const teamsReady = Boolean(match.homeTeam && match.awayTeam);
  const homeRoster = teams.find((t) => t.id === match.homeTeamId)?.players ?? [];
  const awayRoster = teams.find((t) => t.id === match.awayTeamId)?.players ?? [];
  const allRosterNames = [...homeRoster, ...awayRoster].map((p) => p.name);

  const sendEvent = async (payload: Record<string, unknown>) => {
    if (!canOperate) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.recordEvent(match.id, payload);
      setPlayerName('');
      setAssistName('');
      if (res.autoRedCardPlayers && res.autoRedCardPlayers.length > 0 && payload.type === 'yellow_card') {
        setNotice(`2nd Yellow Card -> Automatic Red Card issued to ${res.autoRedCardPlayers.join(', ')}`);
      }
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record event');
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async (eventId: string) => {
    if (!canOperate) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.undoEvent(match.id, eventId);
      setNotice('Event undone — match score, cards, and bracket recomputed cleanly.');
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Undo failed');
    } finally {
      setBusy(false);
    }
  };

  const isKnockoutTied =
    match.stage === 'knockout' &&
    match.status !== 'finished' &&
    match.homeScore === match.awayScore;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-950 px-5 py-4">
          <div>
            <div className="font-mono text-xs text-emerald-400">
              {match.label} · {match.pitch || 'Pitch TBD'}
            </div>
            <h2 className="text-base font-semibold text-white">Live Match Operator &amp; Ledger</h2>
          </div>
          <button
            type="button"
            aria-label="Close match modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Scoreboard */}
          <div className="grid grid-cols-3 items-center rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-center">
            <div>
              <div className="text-sm font-bold text-white">{match.homeTeam?.name || 'TBD'}</div>
              <div className="font-mono text-xs text-slate-400">
                Y:{match.homeYellowCards} · R:{match.homeRedCards}
              </div>
            </div>
            <div>
              <div
                data-testid="modal-scoreboard"
                className="font-mono text-3xl font-extrabold text-emerald-400"
              >
                {match.homeScore} - {match.awayScore}
              </div>
              {typeof match.homePenaltyScore === 'number' &&
                typeof match.awayPenaltyScore === 'number' && (
                  <div className="font-mono text-xs font-bold text-amber-300 mt-0.5">
                    PEN: {match.homePenaltyScore} - {match.awayPenaltyScore}
                  </div>
                )}
              <div className="mt-1 inline-block rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                {match.status}
              </div>
            </div>
            <div>
              <div className="text-sm font-bold text-white">{match.awayTeam?.name || 'TBD'}</div>
              <div className="font-mono text-xs text-slate-400">
                Y:{match.awayYellowCards} · R:{match.awayRedCards}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
              {notice}
            </div>
          )}

          {!canOperate && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-amber-400" />
                <span>Referee or Organizer role is required to score events or undo the ledger.</span>
              </div>
              <button
                type="button"
                onClick={onRequireLogin}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Staff Sign-In
              </button>
            </div>
          )}

          {canOperate && teamsReady && match.status !== 'finished' && (
            <div className="space-y-3">
              <datalist id="pitchops-roster-list">
                {allRosterNames.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <input
                  type="text"
                  list="pitchops-roster-list"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Player name"
                  className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  list="pitchops-roster-list"
                  value={assistName}
                  onChange={(e) => setAssistName(e.target.value)}
                  placeholder="Assist (optional)"
                  className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={150}
                  value={minute}
                  onChange={(e) => setMinute(Number(e.target.value))}
                  aria-label="Event minute"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white"
                  placeholder="Min"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void sendEvent({
                      type: 'goal',
                      teamId: match.homeTeamId,
                      playerName: playerName || `${match.homeTeam!.shortCode} Forward`,
                      assistPlayerName: assistName || undefined,
                      minute,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <PlusCircle className="h-3.5 w-3.5" /> Goal {match.homeTeam!.shortCode}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void sendEvent({
                      type: 'goal',
                      teamId: match.awayTeamId,
                      playerName: playerName || `${match.awayTeam!.shortCode} Forward`,
                      assistPlayerName: assistName || undefined,
                      minute,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  <PlusCircle className="h-3.5 w-3.5" /> Goal {match.awayTeam!.shortCode}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void sendEvent({
                      type: 'yellow_card',
                      teamId: match.homeTeamId,
                      playerName: playerName || 'Home Player',
                      minute,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
                >
                  <ShieldAlert className="h-3.5 w-3.5" /> Yellow {match.homeTeam!.shortCode}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void sendEvent({
                      type: 'yellow_card',
                      teamId: match.awayTeamId,
                      playerName: playerName || 'Away Player',
                      minute,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
                >
                  <ShieldAlert className="h-3.5 w-3.5" /> Yellow {match.awayTeam!.shortCode}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void sendEvent({
                      type: 'red_card',
                      teamId: match.homeTeamId,
                      playerName: playerName || 'Home Player',
                      minute,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                >
                  <ShieldAlert className="h-3.5 w-3.5" /> Red {match.homeTeam!.shortCode}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void sendEvent({
                      type: 'red_card',
                      teamId: match.awayTeamId,
                      playerName: playerName || 'Away Player',
                      minute,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                >
                  <ShieldAlert className="h-3.5 w-3.5" /> Red {match.awayTeam!.shortCode}
                </button>
              </div>

              {isKnockoutTied && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                    <Target className="h-3.5 w-3.5" />
                    Knockout Draw — Penalty Shootout Controls
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void sendEvent({
                          type: 'penalty_scored',
                          teamId: match.homeTeamId,
                          playerName: playerName || `${match.homeTeam!.shortCode} Kicker`,
                          minute: 120,
                        })
                      }
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200"
                    >
                      +1 Pen {match.homeTeam!.shortCode}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void sendEvent({
                          type: 'penalty_scored',
                          teamId: match.awayTeamId,
                          playerName: playerName || `${match.awayTeam!.shortCode} Kicker`,
                          minute: 120,
                        })
                      }
                      className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-semibold text-sky-200"
                    >
                      +1 Pen {match.awayTeam!.shortCode}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span>Or finish with Shootout Total:</span>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      aria-label="Home penalty score"
                      value={homePen}
                      onChange={(e) => setHomePen(Number(e.target.value))}
                      className="w-14 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-center text-white"
                    />
                    <span>-</span>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      aria-label="Away penalty score"
                      value={awayPen}
                      onChange={(e) => setAwayPen(Number(e.target.value))}
                      className="w-14 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-center text-white"
                    />
                    <button
                      type="button"
                      disabled={busy || homePen === awayPen}
                      onClick={() =>
                        void sendEvent({
                          type: 'fulltime',
                          minute: 120,
                          homePenaltyScore: homePen,
                          awayPenaltyScore: awayPen,
                        })
                      }
                      className="ml-auto rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                    >
                      Finish via Penalties
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
                {match.status === 'scheduled' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendEvent({ type: 'kickoff', minute: 0 })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200"
                  >
                    <Play className="h-3.5 w-3.5" /> Kickoff
                  </button>
                )}
                {match.status === 'live' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendEvent({ type: 'halftime', minute: 20 })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200"
                  >
                    <PauseCircle className="h-3.5 w-3.5" /> Half-Time
                  </button>
                )}
                {match.status === 'halftime' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendEvent({ type: 'second_half', minute: 21 })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200"
                  >
                    <Play className="h-3.5 w-3.5" /> 2nd Half
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendEvent({ type: 'fulltime', minute: 90 })}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
                >
                  <Flag className="h-3.5 w-3.5" /> End Match (Full-Time)
                </button>
              </div>
            </div>
          )}

          {/* Event Ledger with 1-Click Undo */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Event-Sourced Match Ledger ({match.events.length})
              </div>
              {canOperate && match.events.length > 0 && (
                <span className="text-[11px] text-slate-500">
                  1-Click Undo recalculates score, cards &amp; bracket safely
                </span>
              )}
            </div>
            <div className="max-h-52 overflow-y-auto space-y-1.5">
              {match.events.length === 0 ? (
                <p className="text-xs text-slate-500">No events recorded yet.</p>
              ) : (
                [...match.events].reverse().map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-emerald-400 shrink-0">{ev.minute}&apos;</span>
                      <span className="uppercase font-mono text-[10px] rounded bg-slate-800 px-1.5 py-0.5 text-slate-300 shrink-0">
                        {ev.type.replace(/_/g, ' ')}
                      </span>
                      <span className="text-slate-100 truncate">
                        {ev.playerName || ev.note || ''}
                        {ev.assistPlayerName ? ` (ast. ${ev.assistPlayerName})` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {match.winnerTeamId && ev.type === 'fulltime' && (
                        <Trophy className="h-3.5 w-3.5 text-amber-400" />
                      )}
                      {canOperate && (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Undo ${ev.type} event`}
                          onClick={() => void handleUndo(ev.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-200 disabled:opacity-40"
                        >
                          <RotateCcw className="h-2.5 w-2.5" /> Undo
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
