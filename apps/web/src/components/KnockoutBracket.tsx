'use client';

import type { MatchItem } from '@/lib/api';

interface Props {
  matches: MatchItem[];
  onSelectMatch: (match: MatchItem) => void;
}

const CARD_W = 224;
const CARD_H = 82;
const COL_GAP = 72;
const ROW_UNIT = 112;

export function KnockoutBracket({ matches, onSelectMatch }: Props) {
  if (matches.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center text-sm text-slate-400">
        Knockout bracket has not been seeded yet. Finish the group stage and click{' '}
        <strong className="text-emerald-300">Generate Knockout Bracket (1A vs 2B)</strong> to render the live SVG tree.
      </div>
    );
  }

  const roundsMap = new Map<number, MatchItem[]>();
  for (const m of matches) {
    const arr = roundsMap.get(m.roundNumber) || [];
    arr.push(m);
    roundsMap.set(m.roundNumber, arr);
  }

  const roundNums = Array.from(roundsMap.keys()).sort((a, b) => a - b);
  const firstRoundCount = roundsMap.get(roundNums[0]!)?.length || 1;
  const svgW = roundNums.length * (CARD_W + COL_GAP) + 32;
  const svgH = Math.max(260, firstRoundCount * ROW_UNIT + 56);

  // Compute deterministic (x, y) coordinates for every match node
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

  // Build cubic Bezier connector paths from each match to its nextMatchId
  const connectors: Array<{ key: string; d: string; active: boolean }> = [];
  for (const m of matches) {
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
    <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50 p-4">
      <svg width={svgW} height={svgH} className="block mx-auto select-none">
        {/* Round Column Headers */}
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

        {/* Cubic Bezier Bracket Connectors */}
        {connectors.map((c) => (
          <path
            key={c.key}
            d={c.d}
            fill="none"
            stroke={c.active ? '#10b981' : '#334155'}
            strokeWidth={c.active ? 2.2 : 1.5}
          />
        ))}

        {/* Interactive Match Cards */}
        {matches.map((m) => {
          const pos = coords.get(m.id);
          if (!pos) return null;
          const isLive = m.status === 'live';
          const homeWon = m.winnerTeamId && m.winnerTeamId === m.homeTeamId;
          const awayWon = m.winnerTeamId && m.winnerTeamId === m.awayTeamId;

          return (
            <g
              key={m.id}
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
              {/* Divider */}
              <line x1={0} y1={CARD_H / 2} x2={CARD_W} y2={CARD_H / 2} stroke="#1e293b" strokeWidth={1} />

              {/* Home Team Row */}
              <circle
                cx={16}
                cy={21}
                r={5}
                fill={m.homeTeam?.color || '#475569'}
              />
              <text
                x={28}
                y={25}
                fill={homeWon ? '#34d399' : m.homeTeam ? '#f8fafc' : '#64748b'}
                fontSize={12.5}
                fontWeight={homeWon ? 700 : 500}
              >
                {(m.homeTeam?.name || 'TBD').slice(0, 18)}
              </text>
              <text
                x={CARD_W - 14}
                y={25}
                textAnchor="end"
                fill={homeWon ? '#34d399' : '#cbd5e1'}
                fontSize={13}
                fontWeight={700}
              >
                {m.homeTeam ? m.homeScore : '-'}
              </text>

              {/* Away Team Row */}
              <circle
                cx={16}
                cy={61}
                r={5}
                fill={m.awayTeam?.color || '#475569'}
              />
              <text
                x={28}
                y={65}
                fill={awayWon ? '#34d399' : m.awayTeam ? '#f8fafc' : '#64748b'}
                fontSize={12.5}
                fontWeight={awayWon ? 700 : 500}
              >
                {(m.awayTeam?.name || 'TBD').slice(0, 18)}
              </text>
              <text
                x={CARD_W - 14}
                y={65}
                textAnchor="end"
                fill={awayWon ? '#34d399' : '#cbd5e1'}
                fontSize={13}
                fontWeight={700}
              >
                {m.awayTeam ? m.awayScore : '-'}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
