import { ImageResponse } from 'next/og';
import type { TournamentView } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const { searchParams } = new URL(req.url);
  const template = searchParams.get('template') || 'matchday';
  const requestedMatchId = searchParams.get('matchId') || '';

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

  // TEMPLATE 2: KNOCKOUT BRACKET & CHAMPION
  if (template === 'bracket') {
    const ko = view.knockoutMatches.filter((m) => !m.isThirdPlace);
    const thirdPlace = view.knockoutMatches.find((m) => m.isThirdPlace);
    const semis = ko.filter((m) => m.label.toLowerCase().includes('semifinal'));
    const finalMatch = ko.find((m) => !m.nextMatchId);
    const champion = view.championTeam;

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            background: 'linear-gradient(135deg, #070d19 0%, #0f172a 55%, #07261f 100%)',
            color: '#f8fafc',
            padding: '40px 48px',
            fontFamily: 'sans-serif',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', fontSize: 15, color: '#fbbf24', fontWeight: 700, letterSpacing: 2 }}>
                KNOCKOUT STAGE &amp; ROAD TO THE FINAL
              </div>
              <div style={{ display: 'flex', fontSize: 38, fontWeight: 800, marginTop: 6 }}>
                {view.tournament.name}
              </div>
            </div>
            {champion && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-end',
                  background: 'rgba(245, 158, 11, 0.16)',
                  border: '2px solid #f59e0b',
                  borderRadius: 16,
                  padding: '12px 22px',
                }}
              >
                <div style={{ display: 'flex', fontSize: 13, fontWeight: 800, color: '#fbbf24', letterSpacing: 2 }}>
                  CHAMPION
                </div>
                <div style={{ display: 'flex', fontSize: 28, fontWeight: 800, color: '#ffffff' }}>
                  {champion.name}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 28, alignItems: 'center', flex: 1, marginTop: 20 }}>
            {ko.length === 0 ? (
              <div
                style={{
                  display: 'flex',
                  flex: 1,
                  justifyContent: 'center',
                  alignItems: 'center',
                  border: '2px dashed #334155',
                  borderRadius: 18,
                  padding: 40,
                  fontSize: 24,
                  color: '#94a3b8',
                }}
              >
                Group Stage in progress — Knockout Bracket unlocks upon completion
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20, flex: 1 }}>
                  <div style={{ display: 'flex', fontSize: 15, fontWeight: 700, color: '#38bdf8' }}>
                    SEMIFINALS
                  </div>
                  {(semis.length > 0 ? semis : ko.slice(0, 2)).map((m) => (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        background: 'rgba(15,23,42,0.85)',
                        border: '1px solid #334155',
                        borderRadius: 14,
                        padding: '16px 20px',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20, fontWeight: 700 }}>
                        <span>{m.homeTeam?.name || 'TBD'}</span>
                        <span style={{ color: '#34d399' }}>
                          {typeof m.homePenaltyScore === 'number'
                            ? `${m.homeScore} (${m.homePenaltyScore})`
                            : `${m.homeScore}`}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20, fontWeight: 700 }}>
                        <span>{m.awayTeam?.name || 'TBD'}</span>
                        <span style={{ color: '#34d399' }}>
                          {typeof m.awayPenaltyScore === 'number'
                            ? `${m.awayScore} (${m.awayPenaltyScore})`
                            : `${m.awayScore}`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 20, flex: 1 }}>
                  <div style={{ display: 'flex', fontSize: 15, fontWeight: 700, color: '#fbbf24' }}>
                    GRAND FINAL
                  </div>
                  {finalMatch && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        background: 'rgba(16,185,129,0.12)',
                        border: '2px solid #10b981',
                        borderRadius: 16,
                        padding: '22px 24px',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 24, fontWeight: 800 }}>
                        <span>{finalMatch.homeTeam?.name || 'Winner SF #1'}</span>
                        <span style={{ color: '#34d399' }}>
                          {typeof finalMatch.homePenaltyScore === 'number'
                            ? `${finalMatch.homeScore} (${finalMatch.homePenaltyScore})`
                            : `${finalMatch.homeScore}`}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 24, fontWeight: 800 }}>
                        <span>{finalMatch.awayTeam?.name || 'Winner SF #2'}</span>
                        <span style={{ color: '#34d399' }}>
                          {typeof finalMatch.awayPenaltyScore === 'number'
                            ? `${finalMatch.awayScore} (${finalMatch.awayPenaltyScore})`
                            : `${finalMatch.awayScore}`}
                        </span>
                      </div>
                    </div>
                  )}

                  {thirdPlace && (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        background: 'rgba(15,23,42,0.8)',
                        border: '1px solid #334155',
                        borderRadius: 12,
                        padding: '12px 18px',
                        fontSize: 16,
                      }}
                    >
                      <span style={{ color: '#fbbf24', fontWeight: 700 }}>3RD PLACE</span>
                      <span>
                        {`${thirdPlace.homeTeam?.shortCode || 'TBD'} ${thirdPlace.homeScore} - ${thirdPlace.awayScore} ${thirdPlace.awayTeam?.shortCode || 'TBD'}`}
                      </span>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, color: '#64748b' }}>
            <span>PitchOps v2.0 · Live Tournament Engine</span>
            <span>{`pitchops.live/${view.tournament.slug}`}</span>
          </div>
        </div>
      ),
      { width: 1200, height: 630 },
    );
  }

  // TEMPLATE 3: SINGLE MATCH SPOTLIGHT
  if (template === 'match') {
    const match =
      view.matches.find((m) => m.id === requestedMatchId) ||
      view.matches.find((m) => ['live', 'halftime', 'penalties'].includes(m.status)) ||
      view.matches.filter((m) => m.status === 'finished').slice(-1)[0] ||
      view.matches[0];

    const goals = (match?.events || []).filter((e) => e.type === 'goal' || e.type === 'own_goal');
    const penLine =
      match &&
      typeof match.homePenaltyScore === 'number' &&
      typeof match.awayPenaltyScore === 'number'
        ? `PENALTIES: ${match.homePenaltyScore} - ${match.awayPenaltyScore}`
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
            background: 'linear-gradient(135deg, #060f1c 0%, #0d1d34 50%, #091d19 100%)',
            color: '#f8fafc',
            padding: '44px 52px',
            fontFamily: 'sans-serif',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', fontSize: 18, color: '#34d399', fontWeight: 800, letterSpacing: 2 }}>
              {`${view.tournament.name.toUpperCase()} · ${match?.label || 'MATCHDAY'}`}
            </div>
            <div
              style={{
                display: 'flex',
                background: match?.status === 'live' ? '#e11d48' : '#1e293b',
                borderRadius: 999,
                padding: '6px 18px',
                fontSize: 15,
                fontWeight: 800,
              }}
            >
              {(match?.status || 'SCHEDULED').toUpperCase()}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid #334155',
              borderRadius: 24,
              padding: '38px 44px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: 340 }}>
              <div style={{ display: 'flex', fontSize: 18, color: '#34d399', fontWeight: 700 }}>
                {match?.homeTeam?.shortCode || 'HOME'}
              </div>
              <div style={{ display: 'flex', fontSize: 36, fontWeight: 800, marginTop: 6 }}>
                {match?.homeTeam?.name || 'TBD'}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ display: 'flex', fontSize: 80, fontWeight: 900, color: '#34d399' }}>
                {`${match?.homeScore ?? 0} - ${match?.awayScore ?? 0}`}
              </div>
              {penLine && (
                <div style={{ display: 'flex', fontSize: 20, fontWeight: 800, color: '#fbbf24', marginTop: 4 }}>
                  {penLine}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', width: 340 }}>
              <div style={{ display: 'flex', fontSize: 18, color: '#38bdf8', fontWeight: 700 }}>
                {match?.awayTeam?.shortCode || 'AWAY'}
              </div>
              <div style={{ display: 'flex', fontSize: 36, fontWeight: 800, marginTop: 6, textAlign: 'right' }}>
                {match?.awayTeam?.name || 'TBD'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 18, fontSize: 16, color: '#cbd5e1' }}>
              <span style={{ color: '#fbbf24', fontWeight: 700 }}>GOALS:</span>
              {goals.length === 0 ? (
                <span>No goals recorded yet</span>
              ) : (
                goals.slice(0, 5).map((g) => (
                  <span key={g.id}>{`${g.playerName || 'Goal'} ${g.minute}'`}</span>
                ))
              )}
            </div>
            <div style={{ display: 'flex', fontSize: 15, color: '#64748b' }}>
              {match?.pitch || 'PitchOps Live'}
            </div>
          </div>
        </div>
      ),
      { width: 1200, height: 630 },
    );
  }

  // TEMPLATE 1 (DEFAULT): MATCHDAY STANDINGS + TOP SCORERS
  const groupEntries = Object.entries(view.standingsByGroup).slice(0, 2);
  const topScorers = view.topScorers.slice(0, 4);
  const liveMatch =
    view.matches.find((m) => ['live', 'halftime', 'penalties'].includes(m.status)) ||
    view.matches.filter((m) => m.status === 'finished').slice(-1)[0];

  const liveBadgeText = liveMatch
    ? `${liveMatch.status === 'finished' ? 'LATEST RESULT' : 'LIVE NOW'} · ${liveMatch.label}`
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
                  color: liveMatch.status === 'finished' ? '#38bdf8' : '#f43f5e',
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
                  {`${s.playerName} (${s.shortCode}) ${s.goals}G/${s.assists}A`}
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
