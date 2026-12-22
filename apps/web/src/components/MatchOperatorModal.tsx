'use client';

import { useState } from 'react';
import { Flag, Play, PlusCircle, ShieldAlert, Trophy, X } from 'lucide-react';
import { api, type MatchItem } from '@/lib/api';

interface Props {
  match: MatchItem | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function MatchOperatorModal({ match, onClose, onUpdated }: Props) {
  const [playerName, setPlayerName] = useState('');
  const [minute, setMinute] = useState(25);
  const [busy, setBusy] = useState(false);

  if (!match) return null;

  const sendEvent = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api.recordEvent(match.id, payload);
      setPlayerName('');
      onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const teamsReady = Boolean(match.homeTeam && match.awayTeam);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <div className="font-mono text-xs text-emerald-400">
              {match.label} · {match.pitch || 'Pitch TBD'}
            </div>
            <h2 className="text-base font-semibold text-white">Live Match Operator</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Live Scoreboard */}
          <div className="grid grid-cols-3 items-center rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-center">
            <div>
              <div className="text-sm font-bold text-white">{match.homeTeam?.name || 'TBD'}</div>
              <div className="font-mono text-xs text-slate-400">
                Y:{match.homeYellowCards} · R:{match.homeRedCards}
              </div>
            </div>
            <div>
              <div className="font-mono text-3xl font-extrabold text-emerald-400">
                {match.homeScore} - {match.awayScore}
              </div>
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

          {teamsReady && match.status !== 'finished' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Player name (optional)"
                  className="col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={minute}
                  onChange={(e) => setMinute(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white"
                  placeholder="Min"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void sendEvent({
                      type: 'goal',
                      teamId: match.homeTeamId,
                      playerName: playerName || `${match.homeTeam!.shortCode} Forward`,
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
                      playerName: playerName || 'Player',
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
                      playerName: playerName || 'Player',
                      minute,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
                >
                  <ShieldAlert className="h-3.5 w-3.5" /> Yellow {match.awayTeam!.shortCode}
                </button>
              </div>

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

          {/* Event Timeline */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Match Event Ledger ({match.events.length})
            </div>
            <div className="max-h-44 overflow-y-auto space-y-1.5">
              {match.events.length === 0 ? (
                <p className="text-xs text-slate-500">No events recorded yet.</p>
              ) : (
                match.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-emerald-400">{ev.minute}&apos;</span>
                      <span className="uppercase font-mono text-[10px] rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        {ev.type.replace('_', ' ')}
                      </span>
                      <span className="text-slate-100">{ev.playerName || ev.note || ''}</span>
                    </div>
                    {match.winnerTeamId && ev.type === 'fulltime' && (
                      <Trophy className="h-3.5 w-3.5 text-amber-400" />
                    )}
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
