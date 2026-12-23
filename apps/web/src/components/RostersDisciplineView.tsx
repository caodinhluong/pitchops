'use client';

import { useState } from 'react';
import { ShieldAlert, Trash2, UserPlus, Users } from 'lucide-react';
import {
  api,
  canRole,
  type SuspensionRow,
  type TeamItem,
  type TopScorerRow,
  type UserRole,
} from '@/lib/api';

interface Props {
  tournamentId: string;
  teams: TeamItem[];
  topScorers: TopScorerRow[];
  suspensions: SuspensionRow[];
  userRole?: UserRole;
  onUpdated: () => void;
}

export function RostersDisciplineView({
  tournamentId,
  teams,
  topScorers,
  suspensions,
  userRole,
  onUpdated,
}: Props) {
  const canOrganize = canRole(userRole, 'organizer');
  const [selectedTeamId, setSelectedTeamId] = useState(teams[0]?.id || '');
  const [playerName, setPlayerName] = useState('');
  const [jerseyNumber, setJerseyNumber] = useState(14);
  const [position, setPosition] = useState('FWD');
  const [busy, setBusy] = useState(false);

  const handleAddPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    const tid = selectedTeamId || teams[0]?.id;
    if (!tid || !playerName.trim()) return;
    setBusy(true);
    try {
      await api.addPlayer(tournamentId, tid, {
        name: playerName.trim(),
        jerseyNumber,
        position,
      });
      setPlayerName('');
      onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (playerId: string) => {
    setBusy(true);
    try {
      await api.removePlayer(playerId);
      onUpdated();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Golden Boot + Assists */}
        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Users className="h-4 w-4 text-amber-400" />
              Golden Boot &amp; Playmaker Leaderboard
            </div>
            <span className="font-mono text-[11px] text-slate-400">Goals · Assists · G+A</span>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/60 font-mono text-[10px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-2">#</th>
                <th className="px-2 py-2">Player</th>
                <th className="px-2 py-2">Team</th>
                <th className="px-2 py-2 text-center">Goals</th>
                <th className="px-2 py-2 text-center">Assists</th>
                <th className="px-4 py-2 text-right">G+A</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {topScorers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No goals or assists recorded yet.
                  </td>
                </tr>
              ) : (
                topScorers.map((s, idx) => (
                  <tr key={`${s.teamId}-${s.playerName}`} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono text-slate-500">{idx + 1}</td>
                    <td className="px-2 py-2.5 font-medium text-white">{s.playerName}</td>
                    <td className="px-2 py-2.5 text-slate-400">{s.teamName}</td>
                    <td className="px-2 py-2.5 text-center font-mono font-bold text-amber-300">
                      {s.goals}
                    </td>
                    <td className="px-2 py-2.5 text-center font-mono text-sky-300">{s.assists}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-300">
                      {s.goalContributions}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Disciplinary Suspension Watch */}
        <div className="lg:col-span-5 rounded-xl border border-rose-500/20 bg-slate-900/60 overflow-hidden h-fit">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert className="h-4 w-4 text-rose-400" />
              Disciplinary Suspension Watch
            </div>
            <span className="rounded bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
              {suspensions.length} flagged
            </span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {suspensions.length === 0 ? (
              <div className="p-5 text-xs text-slate-500">
                Clean tournament so far — zero active player suspensions.
              </div>
            ) : (
              suspensions.map((s) => (
                <div
                  key={`${s.teamId}-${s.playerName}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">{s.playerName}</div>
                    <div className="text-[11px] text-slate-400">{s.teamName}</div>
                    <div className="text-[11px] text-rose-300 mt-0.5">{s.reason}</div>
                  </div>
                  <div className="font-mono text-[11px] text-right">
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300 mr-1">
                      Y:{s.yellowCards}
                    </span>
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
                      R:{s.redCards}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Add Player Form (Organizer) */}
      {canOrganize && teams.length > 0 && (
        <form
          onSubmit={(e) => void handleAddPlayer(e)}
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Team</label>
            <select
              value={selectedTeamId || teams[0]!.id}
              onChange={(e) => setSelectedTeamId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-w-[180px]">
            <label className="block text-[11px] text-slate-400 mb-1">Player Full Name</label>
            <input
              type="text"
              required
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="e.g. Nguyen Quang Hai"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
            />
          </div>
          <div className="w-20">
            <label className="block text-[11px] text-slate-400 mb-1">Jersey #</label>
            <input
              type="number"
              min={1}
              max={99}
              value={jerseyNumber}
              onChange={(e) => setJerseyNumber(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
            />
          </div>
          <div className="w-24">
            <label className="block text-[11px] text-slate-400 mb-1">Pos</label>
            <select
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="GK">GK</option>
              <option value="DEF">DEF</option>
              <option value="MID">MID</option>
              <option value="FWD">FWD</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" /> Register Player
          </button>
        </form>
      )}

      {/* Team Rosters Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {teams.map((t) => (
          <div
            key={t.id}
            className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: t.color }}
                />
                <span className="text-xs font-semibold text-white truncate">{t.name}</span>
              </div>
              <span className="font-mono text-[10px] text-slate-400">{t.shortCode}</span>
            </div>
            <div className="divide-y divide-slate-800/60">
              {(t.players ?? []).length === 0 ? (
                <div className="px-3.5 py-4 text-[11px] text-slate-500">No players registered.</div>
              ) : (
                (t.players ?? []).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3.5 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-emerald-400 w-5">
                        #{p.jerseyNumber}
                      </span>
                      <span className="text-slate-200 truncate">{p.name}</span>
                      <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-slate-400">
                        {p.position}
                      </span>
                    </div>
                    {canOrganize && (
                      <button
                        type="button"
                        aria-label={`Remove ${p.name}`}
                        onClick={() => void handleDelete(p.id)}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
