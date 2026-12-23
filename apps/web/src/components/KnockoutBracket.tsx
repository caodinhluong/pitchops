'use client';

import { Award, Crown } from 'lucide-react';
import type { MatchItem, TeamItem } from '@/lib/api';

interface Props {
  matches: MatchItem[];
  championTeam?: TeamItem | null;
  onSelectMatch: (match: MatchItem) => void;
}

const CARD_W = 248;
const CARD_H = 88;
const COL_GAP = 72;
const ROW_UNIT = 118;

function formatScore(score: number, pen?: number | null): string {
  if (typeof pen === 'number') return `${score} (${pen})`;
  return String(score);
}

export function KnockoutBracket({ matches, championTeam, onSelectMatch }: Props) {
  if (matches.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center text-sm text-slate-400">
        Knockout bracket has not been seeded yet. Finish the group stage and click{' '}
        <strong className="text-emerald-300">Generate Knockout Bracket (1A vs 2B)</strong> to render the live SVG tree.
      </div>
    );
  }

  const mainMatches = matches.filter((m) => !m.isThirdPlace);
  const thirdPlaceMatch = matches.find((m) => m.isThirdPlace) || null;

  const roundsMap = new Map<number, MatchItem[]>();
  for (const m of mainMatches) {
    const arr = roundsMap.get(m.roundNumber) || [];
    arr.push(m);
    roundsMap.set(m.roundNumber, arr);
  }

  const roundNums = Array.from(roundsMap.keys()).sort((a, b) => a - b);
  const firstRoundCount = roundsMap.get(roundNums[0]!)?.length || 1;
  const svgW = roundNums.length * (CARD_W + COL_GAP) + 32;
  const svgH = Math.max(270, firstRoundCount * ROW_UNIT + 56);

  const coords = new Map<string, { x: number; y: number }>();
  roundNums.forEach((rNum, colIdx) => {
    const rMatches = roundsMap.get(rNum)!;
    const step = Math.pow(2, colIdx) * ROW_UNIT;
    const offset = ((Math.pow(2, colIdx) - 1) * ROW_UNIT) / 2 + 34;

    rMatches.forEach((m, idx) => {
      coords.set(m.id, {
        x: 20 + colIdx * (CARD_W + COL_GAP),
        y: offset + idx * step,
      });
    });
  });

  const connectors: Array<{ key: string; d: string; active: boolean }> = [];
  for (const m of mainMatches) {
    if (!m.nextMatchId) continue;
    const from = coords.get(m.id);
    const to = coords.get(m.nextMatchId);
    if (!from || !to) continue;

    const x1 = from.x + CARD_W;
    const y1 = from.y + CARD_H / 2;
    const x2 = to.x;
    const y2 = to.y + CARD_H / 2;
    const midX = (x1 + x2) / 2;

    connectors.push({
      key: `${m.id}->${m.nextMatchId}`,
      d: `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`,
      active: m.status === 'finished',
    });
  }

  return (
    <div className="space-y-4">
      {championTeam && (
        <div
          data-testid="champion-banner"
          className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-slate-900 px-5 py-4"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-amber-300">
                Tournament Champion
              </div>
              <div className="text-lg font-extrabold text-white">{championTeam.name}</div>
            </div>
          </div>
          <span
            className="rounded-full border border-amber-400/40 px-3 py-1 font-mono text-xs font-bold text-amber-200"
            style={{ backgroundColor: `${championTeam.color}33` }}
          >
            {championTeam.shortCode} · WINNER
          </span>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50 p-4">
        <svg width={svgW} height={svgH} className="block mx-auto select-none">
          {roundNums.map((rNum, colIdx) => {
            const sample = roundsMap.get(rNum)?.[0];
            const title = sample?.label.split(' #')[0] || `Round ${rNum}`;
            return (
              <text
                key={`hdr-${rNum}`}
                x={20 + colIdx * (CARD_W + COL_GAP) + CARD_W / 2}
                y={18}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize={11}
                fontWeight={700}
                letterSpacing={1}
              >
                {title.toUpperCase()}
              </text>
            );
          })}

          {connectors.map((c) => (
            <path
              key={c.key}
              data-testid="bracket-connector"
              d={c.d}
              fill="none"
              stroke={c.active ? '#10b981' : '#334155'}
              strokeWidth={c.active ? 2.4 : 1.5}
            />
          ))}

          {mainMatches.map((m) => {
            const pos = coords.get(m.id);
            if (!pos) return null;
            const isLive = ['live', 'halftime', 'penalties'].includes(m.status);
            const homeWon = Boolean(m.winnerTeamId && m.winnerTeamId === m.homeTeamId);
            const awayWon = Boolean(m.winnerTeamId && m.winnerTeamId === m.awayTeamId);
            const hasPen =
              typeof m.homePenaltyScore === 'number' && typeof m.awayPenaltyScore === 'number';

            return (
              <g
                key={m.id}
                data-testid={`bracket-match-${m.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                transform={`translate(${pos.x}, ${pos.y})`}
                onClick={() => onSelectMatch(m)}
                className="cursor-pointer"
              >
                <rect
                  width={CARD_W}
                  height={CARD_H}
                  rx={10}
                  fill="#0b1322"
                  stroke={isLive ? '#f43f5e' : m.status === 'finished' ? '#10b981' : '#334155'}
                  strokeWidth={isLive ? 2 : 1.2}
                />
                <line x1={0} y1={CARD_H / 2} x2={CARD_W} y2={CARD_H / 2} stroke="#1e293b" strokeWidth={1} />

                <circle cx={16} cy={22} r={5} fill={m.homeTeam?.color || '#475569'} />
                <text
                  x={28}
                  y={26}
                  fill={homeWon ? '#34d399' : m.homeTeam ? '#f8fafc' : '#64748b'}
                  fontSize={12.5}
                  fontWeight={homeWon ? 700 : 500}
                >
                  {(m.homeTeam?.name || 'TBD').slice(0, 18)}
                </text>
                <text
                  x={CARD_W - 14}
                  y={26}
                  textAnchor="end"
                  fill={homeWon ? '#34d399' : '#cbd5e1'}
                  fontSize={13}
                  fontWeight={700}
                >
                  {m.homeTeam ? formatScore(m.homeScore, hasPen ? m.homePenaltyScore : null) : '-'}
                </text>

                <circle cx={16} cy={66} r={5} fill={m.awayTeam?.color || '#475569'} />
                <text
                  x={28}
                  y={70}
                  fill={awayWon ? '#34d399' : m.awayTeam ? '#f8fafc' : '#64748b'}
                  fontSize={12.5}
                  fontWeight={awayWon ? 700 : 500}
                >
                  {(m.awayTeam?.name || 'TBD').slice(0, 18)}
                </text>
                <text
                  x={CARD_W - 14}
                  y={70}
                  textAnchor="end"
                  fill={awayWon ? '#34d399' : '#cbd5e1'}
                  fontSize={13}
                  fontWeight={700}
                >
                  {m.awayTeam ? formatScore(m.awayScore, hasPen ? m.awayPenaltyScore : null) : '-'}
                </text>

                {hasPen && (
                  <text
                    x={CARD_W / 2}
                    y={CARD_H - 3}
                    textAnchor="middle"
                    fill="#fbbf24"
                    fontSize={9}
                    fontWeight={700}
                  >
                    PENALTIES
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {thirdPlaceMatch && (
        <div
          onClick={() => onSelectMatch(thirdPlaceMatch)}
          className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/60 hover:border-amber-500/40 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <Award className="h-4 w-4 text-amber-400" />
            <div>
              <div className="text-xs font-semibold text-amber-200">3rd Place Playoff</div>
              <div className="font-mono text-[11px] text-slate-400">
                {thirdPlaceMatch.pitch || 'Pitch TBD'} · Semifinal Losers
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <span className="text-white">{thirdPlaceMatch.homeTeam?.name || 'TBD (SF #1 Loser)'}</span>
            <span className="rounded bg-slate-800 px-2.5 py-1 font-mono text-emerald-300">
              {thirdPlaceMatch.status === 'scheduled'
                ? 'vs'
                : `${thirdPlaceMatch.homeScore} - ${thirdPlaceMatch.awayScore}`}
              {typeof thirdPlaceMatch.homePenaltyScore === 'number' &&
                ` (${thirdPlaceMatch.homePenaltyScore}-${thirdPlaceMatch.awayPenaltyScore} pen)`}
            </span>
            <span className="text-white">{thirdPlaceMatch.awayTeam?.name || 'TBD (SF #2 Loser)'}</span>
          </div>
        </div>
      )}
    </div>
  );
}
