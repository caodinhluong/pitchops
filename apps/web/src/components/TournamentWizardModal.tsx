'use client';

import { useState } from 'react';
import { Trophy, X } from 'lucide-react';
import { api } from '@/lib/api';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: (tournamentId: string) => void;
}

export function TournamentWizardModal({ open, onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [sport, setSport] = useState<'football' | 'pickleball' | 'badminton'>('football');
  const [format, setFormat] = useState<'group_knockout' | 'round_robin' | 'knockout'>(
    'group_knockout',
  );
  const [legs, setLegs] = useState<1 | 2>(1);
  const [thirdPlaceMatch, setThirdPlaceMatch] = useState(true);
  const [pitchesText, setPitchesText] = useState('Pitch A, Pitch B');
  const [matchDurationMin, setMatchDurationMin] = useState(40);
  const [breakMin, setBreakMin] = useState(10);
  const [yellowLimit, setYellowLimit] = useState(2);
  const [teamsText, setTeamsText] = useState(
    'FC Alpha, Beta United, Gamma City, Delta Strikers',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const teamNames = teamsText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const pitches = pitchesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (teamNames.length < 2) {
      setError('Enter at least 2 teams.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await api.createTournament({
        name: name.trim(),
        sport,
        format,
        legs,
        thirdPlaceMatch,
        yellowCardSuspensionLimit: yellowLimit,
        matchDurationMin,
        breakMin,
        pitches: pitches.length > 0 ? pitches : ['Pitch A'],
        teams: teamNames.map((t) => ({ name: t })),
      });
      setName('');
      onCreated(res.tournament.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tournament');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                New Tournament &amp; Constraint-Based Schedule Wizard
              </h2>
              <p className="text-[11px] text-slate-400">
                Berger Circle (1 or 2 Legs) · 3rd-Place Playoff · Conflict-Free Pitch Solver
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close wizard"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Tournament Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Summer Champions Cup 2026"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Sport</label>
              <select
                value={sport}
                onChange={(e) => setSport(e.target.value as typeof sport)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              >
                <option value="football">Football / Futsal</option>
                <option value="pickleball">Pickleball</option>
                <option value="badminton">Badminton</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Competition Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as typeof format)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              >
                <option value="group_knockout">Group Stage + Knockout</option>
                <option value="round_robin">Pure Round-Robin League</option>
                <option value="knockout">Direct Knockout Bracket</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Round-Robin Legs</label>
              <select
                value={legs}
                onChange={(e) => setLegs(Number(e.target.value) as 1 | 2)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              >
                <option value={1}>Single Leg (1x)</option>
                <option value={2}>Double Home &amp; Away (2x)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Yellow Suspension Limit</label>
              <input
                type="number"
                min={1}
                max={10}
                value={yellowLimit}
                onChange={(e) => setYellowLimit(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Pitches (comma-separated)
              </label>
              <input
                type="text"
                value={pitchesText}
                onChange={(e) => setPitchesText(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Match Duration (min)</label>
              <input
                type="number"
                min={10}
                max={120}
                value={matchDurationMin}
                onChange={(e) => setMatchDurationMin(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Break Buffer (min)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={breakMin}
                onChange={(e) => setBreakMin(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={thirdPlaceMatch}
              onChange={(e) => setThirdPlaceMatch(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 accent-emerald-500"
            />
            Include 3rd Place Playoff (automatically fed by Semifinal losers)
          </label>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Teams (comma or newline separated)
            </label>
            <textarea
              rows={3}
              value={teamsText}
              onChange={(e) => setTeamsText(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {busy ? 'Scheduling...' : 'Generate Conflict-Free Schedule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
