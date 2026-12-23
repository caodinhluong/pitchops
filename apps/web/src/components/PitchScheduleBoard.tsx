'use client';

import { useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, MapPin } from 'lucide-react';
import { api, canRole, type MatchItem, type UserRole } from '@/lib/api';

interface Props {
  pitches: string[];
  matches: MatchItem[];
  userRole?: UserRole;
  onSelectMatch: (m: MatchItem) => void;
  onRescheduled: () => void;
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function PitchScheduleBoard({
  pitches,
  matches,
  userRole,
  onSelectMatch,
  onRescheduled,
}: Props) {
  const canOrganize = canRole(userRole, 'organizer');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [targetPitch, setTargetPitch] = useState('');
  const [targetTime, setTargetTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const pitchList = Array.from(
    new Set([
      ...pitches,
      ...matches.map((m) => m.pitch).filter((p): p is string => Boolean(p)),
    ]),
  );

  const startEdit = (m: MatchItem) => {
    setEditingId(m.id);
    setTargetPitch(m.pitch || pitchList[0] || 'Pitch A');
    setTargetTime(toDatetimeLocalValue(m.scheduledAt));
    setConflictMsg(null);
    setSuccessMsg(null);
  };

  const handleSave = async (matchId: string) => {
    if (!targetPitch || !targetTime) return;
    setBusy(true);
    setConflictMsg(null);
    setSuccessMsg(null);
    try {
      await api.rescheduleMatch(matchId, {
        pitch: targetPitch,
        scheduledAt: new Date(targetTime).toISOString(),
      });
      setEditingId(null);
      setSuccessMsg('Match rescheduled cleanly with zero pitch or team overlap.');
      onRescheduled();
    } catch (err) {
      setConflictMsg(err instanceof Error ? err.message : 'Schedule conflict detected');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Conflict-Checked Pitch Timeline Board
          </h2>
          <p className="text-xs text-slate-400">
            Parallel pitch allocation guarded by PostgreSQL advisory locks against double-booked pitches or teams.
          </p>
        </div>
      </div>

      {conflictMsg && (
        <div
          role="alert"
          data-testid="schedule-conflict-alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{conflictMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {pitchList.map((pitchName) => {
          const laneMatches = matches
            .filter((m) => (m.pitch || 'Unassigned') === pitchName)
            .sort((a, b) => {
              const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
              const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
              return ta - tb;
            });

          return (
            <div
              key={pitchName}
              className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <MapPin className="h-4 w-4 text-emerald-400" />
                  {pitchName}
                </div>
                <span className="font-mono text-xs text-slate-400">
                  {laneMatches.length} fixtures
                </span>
              </div>

              <div className="divide-y divide-slate-800/70">
                {laneMatches.map((m) => {
                  const isEditing = editingId === m.id;
                  return (
                    <div key={m.id} className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectMatch(m)}
                          className="text-left hover:text-emerald-300"
                        >
                          <div className="font-mono text-[11px] text-slate-400">
                            {m.scheduledAt
                              ? new Date(m.scheduledAt).toLocaleString([], {
                                  month: 'short',
                                  day: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'TBD'}{' '}
                            · {m.label}
                          </div>
                          <div className="text-xs font-semibold text-white mt-0.5">
                            {m.homeTeam?.name || 'TBD'}{' '}
                            <span className="text-emerald-400 font-mono">
                              {m.status === 'scheduled' ? 'vs' : `${m.homeScore}-${m.awayScore}`}
                            </span>{' '}
                            {m.awayTeam?.name || 'TBD'}
                          </div>
                        </button>

                        {canOrganize && !isEditing && (
                          <button
                            type="button"
                            onClick={() => startEdit(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/40"
                          >
                            <CalendarClock className="h-3 w-3" /> Reschedule
                          </button>
                        )}
                      </div>

                      {isEditing && (
                        <div className="rounded-lg border border-slate-700 bg-slate-950 p-3 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              aria-label="Target pitch"
                              value={targetPitch}
                              onChange={(e) => setTargetPitch(e.target.value)}
                              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                            >
                              {pitchList.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                            <input
                              type="datetime-local"
                              aria-label="Target kickoff time"
                              value={targetTime}
                              onChange={(e) => setTargetTime(e.target.value)}
                              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSave(m.id)}
                              className="rounded-md bg-emerald-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                            >
                              {busy ? 'Checking...' : 'Save Schedule'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
