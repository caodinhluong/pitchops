import type { StandingRow } from './standings';

function formatIcsUtc(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export interface CalendarMatchInput {
  id: string;
  label: string;
  stage: string;
  pitch: string | null;
  scheduledAt: Date | null;
  status: string;
  homeScore: number;
  awayScore: number;
  homeTeam: { name: string; shortCode: string } | null;
  awayTeam: { name: string; shortCode: string } | null;
}

/**
 * Generates an RFC-5545 compliant iCalendar (.ics) schedule for Google/Apple Calendar import.
 */
export function buildTournamentIcs(
  tournament: { id: string; name: string; slug: string; sport: string; matchDurationMin: number },
  matches: CalendarMatchInput[],
): string {
  const dtStamp = formatIcsUtc(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PitchOps//Tournament Scheduler v2.0//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(tournament.name)}`,
  ];

  for (const m of matches) {
    if (!m.scheduledAt) continue;
    const start = new Date(m.scheduledAt);
    const end = new Date(start.getTime() + tournament.matchDurationMin * 60_000);
    const home = m.homeTeam?.name ?? 'TBD';
    const away = m.awayTeam?.name ?? 'TBD';
    const scorePart =
      m.status === 'finished' || m.status === 'live' ? ` (${m.homeScore}-${m.awayScore})` : '';

    lines.push(
      'BEGIN:VEVENT',
      `UID:${m.id}@pitchops.live`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${formatIcsUtc(start)}`,
      `DTEND:${formatIcsUtc(end)}`,
      `SUMMARY:${escapeIcsText(`${home} vs ${away}${scorePart} — ${m.label}`)}`,
      `LOCATION:${escapeIcsText(m.pitch || 'Pitch TBD')}`,
      `DESCRIPTION:${escapeIcsText(`${tournament.name} (${tournament.sport}) | Stage: ${m.stage} | Status: ${m.status}`)}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}

function escapeCsvCell(v: string | number | undefined): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildStandingsCsv(standingsByGroup: Record<string, StandingRow[]>): string {
  const header = [
    'Group',
    'Rank',
    'Team',
    'ShortCode',
    'Played',
    'Won',
    'Drawn',
    'Lost',
    'GF',
    'GA',
    'GD',
    'YellowCards',
    'RedCards',
    'FairPlay',
    'Points',
    'TieBreaker',
  ];
  const rows: string[] = [header.join(',')];

  for (const [group, list] of Object.entries(standingsByGroup)) {
    for (const r of list) {
      rows.push(
        [
          group,
          r.rank,
          r.teamName,
          r.shortCode,
          r.played,
          r.won,
          r.drawn,
          r.lost,
          r.goalsFor,
          r.goalsAgainst,
          r.goalDifference,
          r.yellowCards,
          r.redCards,
          r.fairPlayPoints,
          r.points,
          r.tieBreakerNote || '',
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }
  }

  return rows.join('\n') + '\n';
}
