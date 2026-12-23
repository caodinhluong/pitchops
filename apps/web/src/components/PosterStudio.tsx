'use client';

import { useState } from 'react';
import { Download, GitBranch, Image as ImageIcon, Trophy } from 'lucide-react';
import type { MatchItem } from '@/lib/api';

interface Props {
  slug: string;
  matches: MatchItem[];
  posterNonce: number;
}

type PosterTemplate = 'matchday' | 'bracket' | 'match';

export function PosterStudio({ slug, matches, posterNonce }: Props) {
  const [template, setTemplate] = useState<PosterTemplate>('matchday');
  const [selectedMatchId, setSelectedMatchId] = useState<string>(
    matches.find((m) => m.status === 'live')?.id || matches[0]?.id || '',
  );

  const matchParam =
    template === 'match' && selectedMatchId ? `&matchId=${encodeURIComponent(selectedMatchId)}` : '';
  const posterUrl = `/api/poster/${slug}?template=${template}${matchParam}&v=${posterNonce}`;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Satori 3-Template Matchday Poster Studio (1200×630 PNG)
          </h2>
          <p className="text-xs text-slate-400">
            Dynamically rendered on the server with live scores, FIFA standings, SVG knockout winners, and Golden Boot stats.
          </p>
        </div>
        <a
          href={posterUrl}
          download={`${slug}-${template}-poster.png`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
        >
          <Download className="h-3.5 w-3.5" /> Download PNG
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'matchday', label: 'Matchday Standings', icon: ImageIcon },
          { id: 'bracket', label: 'Knockout & Champion', icon: GitBranch },
          { id: 'match', label: 'Single Match Spotlight', icon: Trophy },
        ].map((item) => {
          const Icon = item.icon;
          const active = template === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTemplate(item.id as PosterTemplate)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                active
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}

        {template === 'match' && matches.length > 0 && (
          <select
            aria-label="Select match for spotlight poster"
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="ml-auto rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
          >
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}: {m.homeTeam?.shortCode || 'TBD'} {m.homeScore}-{m.awayScore}{' '}
                {m.awayTeam?.shortCode || 'TBD'}
              </option>
            ))}
          </select>
        )}
      </div>

      <img
        data-testid="poster-preview-img"
        src={posterUrl}
        alt={`PitchOps ${template} poster`}
        className="w-full rounded-xl border border-slate-700 shadow-2xl"
      />
    </div>
  );
}
