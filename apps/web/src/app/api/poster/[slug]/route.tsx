import { ImageResponse } from 'next/og';
import type { TournamentView } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const apiUrl = (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:4001'
  ).replace(/\/$/, '');

  let view: TournamentView | null = null;
  try {
    const res = await fetch(`${apiUrl}/v1/tournaments/${slug}`, { cache: 'no-store' });
    if (res.ok) {
      view = (await res.json()) as TournamentView;
    }
  } catch {
    view = null;
  }

  if (!view) {
    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#060b12',
            color: '#f8fafc',
            fontSize: 36,
            fontWeight: 700,
          }}
        >
          {`PitchOps · Tournament Not Found (${slug})`}
        </div>
      ),
      { width: 1200, height: 630 },
    );
  }

  const groupEntries = Object.entries(view.standingsByGroup).slice(0, 2);
  const topScorers = view.topScorers.slice(0, 4);
  const liveMatch =
    view.matches.find((m) => m.status === 'live') ||
    view.matches.filter((m) => m.status === 'finished').slice(-1)[0];

  const liveBadgeText = liveMatch
    ? `${liveMatch.status === 'live' ? 'LIVE NOW' : 'LATEST RESULT'} · ${liveMatch.label}`
    : '';
  const liveScoreText = liveMatch
    ? `${liveMatch.homeTeam?.shortCode || 'TBD'} ${liveMatch.homeScore} - ${liveMatch.awayScore} ${liveMatch.awayTeam?.shortCode || 'TBD'}`
    : '';

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #06131f 0%, #0b192c 55%, #071e19 100%)',
          color: '#f8fafc',
          padding: '40px 48px',
          fontFamily: 'sans-serif',
        }}
      >
        {/* Top Banner */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 16, color: '#34d399', fontWeight: 700, letterSpacing: 2 }}>
              {`PITCHOPS MATCHDAY REPORT · ${view.tournament.sport.toUpperCase()}`}
            </div>
            <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, marginTop: 6 }}>
              {view.tournament.name}
            </div>
          </div>
          {liveMatch && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid #334155',
                borderRadius: 14,
                padding: '12px 20px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  fontSize: 13,
                  fontWeight: 700,
                  color: liveMatch.status === 'live' ? '#f43f5e' : '#38bdf8',
                }}
              >
                {liveBadgeText}
              </div>
              <div style={{ display: 'flex', fontSize: 26, fontWeight: 800, marginTop: 4 }}>
                {liveScoreText}
              </div>
            </div>
          )}
        </div>

        {/* Standings Columns */}
        <div style={{ display: 'flex', gap: 28, marginTop: 18 }}>
          {groupEntries.map(([group, rows]) => (
            <div
              key={group}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                background: 'rgba(15, 23, 42, 0.78)',
                border: '1px solid #1e293b',
                borderRadius: 16,
                padding: '18px 22px',
              }}
            >
              <div style={{ display: 'flex', fontSize: 18, fontWeight: 700, color: '#38bdf8', marginBottom: 12 }}>
                {group === 'League' ? 'League Standings' : `Group ${group} Standings`}
              </div>
              {rows.slice(0, 4).map((r) => (
                <div
                  key={r.teamId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '9px 0',
                    borderBottom: '1px solid rgba(51,65,85,0.45)',
                    fontSize: 18,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span
                      style={{
                        width: 28,
                        color: r.rank <= 2 ? '#34d399' : '#94a3b8',
                        fontWeight: 700,
                      }}
                    >
                      {`#${r.rank}`}
                    </span>
                    <span style={{ fontWeight: 600 }}>{r.teamName}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 18, color: '#cbd5e1', fontSize: 16 }}>
                    <span>{`P:${r.played}`}</span>
                    <span>{`GD:${r.goalDifference >= 0 ? `+${r.goalDifference}` : r.goalDifference}`}</span>
                    <span style={{ color: '#34d399', fontWeight: 800 }}>{`${r.points} pts`}</span>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>

        {/* Footer: Golden Boot + Branding */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: 14,
            borderTop: '1px solid rgba(51,65,85,0.6)',
          }}
        >
          <div style={{ display: 'flex', gap: 20, fontSize: 16, color: '#cbd5e1' }}>
            <span style={{ color: '#fbbf24', fontWeight: 700 }}>TOP SCORERS:</span>
            {topScorers.length === 0 ? (
              <span>No goals recorded yet</span>
            ) : (
              topScorers.map((s) => (
                <span key={`${s.teamId}-${s.playerName}`}>
                  {`${s.playerName} (${s.shortCode}) ${s.goals}`}
                </span>
              ))
            )}
          </div>
          <div style={{ display: 'flex', fontSize: 15, color: '#64748b', fontWeight: 600 }}>
            {`pitchops.live/${view.tournament.slug}`}
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
