import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { KnockoutBracket } from '@/components/KnockoutBracket';
import { MatchOperatorModal } from '@/components/MatchOperatorModal';
import { PitchScheduleBoard } from '@/components/PitchScheduleBoard';
import { PosterStudio } from '@/components/PosterStudio';
import type { MatchItem, TeamItem } from '@/lib/api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const TEAM_A: TeamItem = {
  id: 'team-a',
  name: 'FC Pho Hien',
  shortCode: 'PHN',
  color: '#10b981',
  groupName: 'A',
  seed: 1,
  players: [{ id: 'p1', teamId: 'team-a', name: 'Nguyen Minh Quan', jerseyNumber: 9, position: 'FWD' }],
};

const TEAM_B: TeamItem = {
  id: 'team-b',
  name: 'Ecopark Dragons',
  shortCode: 'ECO',
  color: '#38bdf8',
  groupName: 'B',
  seed: 2,
  players: [{ id: 'p2', teamId: 'team-b', name: 'Pham Tuan Kiet', jerseyNumber: 11, position: 'FWD' }],
};

const SAMPLE_MATCH: MatchItem = {
  id: 'match-1',
  tournamentId: 'tour-1',
  stage: 'knockout',
  groupName: null,
  roundNumber: 1,
  matchOrder: 1,
  label: 'Semifinals #1',
  homeTeamId: TEAM_A.id,
  awayTeamId: TEAM_B.id,
  homeTeam: TEAM_A,
  awayTeam: TEAM_B,
  winnerTeamId: TEAM_A.id,
  homeScore: 2,
  awayScore: 2,
  homePenaltyScore: 4,
  awayPenaltyScore: 3,
  homeYellowCards: 1,
  awayYellowCards: 0,
  homeRedCards: 0,
  awayRedCards: 0,
  status: 'finished',
  pitch: 'Pitch A',
  scheduledAt: '2026-06-01T10:00:00.000Z',
  isThirdPlace: false,
  nextMatchId: 'match-final',
  nextSlot: 'home',
  events: [
    {
      id: 'ev-1',
      teamId: TEAM_A.id,
      type: 'goal',
      playerName: 'Nguyen Minh Quan',
      assistPlayerName: 'Tran Duc Anh',
      minute: 18,
      note: null,
      createdAt: '2026-06-01T10:18:00.000Z',
    },
  ],
};

describe('Layer 2 — PitchOps v2 Next.js 15 React Component Tests', () => {
  it('KnockoutBracket renders SVG connectors, penalty shootout score, 3rd-place playoff, and Champion banner', () => {
    const onSelect = vi.fn();
    const finalMatch: MatchItem = {
      ...SAMPLE_MATCH,
      id: 'match-final',
      roundNumber: 2,
      label: 'Final',
      nextMatchId: null,
      nextSlot: null,
    };
    const thirdPlace: MatchItem = {
      ...SAMPLE_MATCH,
      id: 'match-3rd',
      roundNumber: 2,
      label: '3rd Place Playoff',
      isThirdPlace: true,
      nextMatchId: null,
      nextSlot: null,
      status: 'scheduled',
      winnerTeamId: null,
      homePenaltyScore: null,
      awayPenaltyScore: null,
    };

    render(
      <KnockoutBracket
        matches={[SAMPLE_MATCH, finalMatch, thirdPlace]}
        championTeam={TEAM_A}
        onSelectMatch={onSelect}
      />,
    );

    expect(screen.getByTestId('champion-banner').textContent).toContain('FC Pho Hien');
    expect(screen.getAllByText('PENALTIES').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('3rd Place Playoff')).toBeTruthy();
    expect(screen.getAllByTestId('bracket-connector')).toHaveLength(1);

    fireEvent.click(screen.getByText('3rd Place Playoff'));
    expect(onSelect).toHaveBeenCalledWith(thirdPlace);
  });

  it('MatchOperatorModal enforces Spectator RBAC lock and unlocks Goal + 1-Click Undo for Referee', async () => {
    const liveMatch: MatchItem = {
      ...SAMPLE_MATCH,
      status: 'live',
      winnerTeamId: null,
      homePenaltyScore: null,
      awayPenaltyScore: null,
    };

    // 1. Spectator sees RBAC lock prompt, no Goal buttons
    const onRequireLogin = vi.fn();
    const { rerender } = render(
      <MatchOperatorModal
        match={liveMatch}
        teams={[TEAM_A, TEAM_B]}
        userRole="spectator"
        onRequireLogin={onRequireLogin}
        onClose={() => {}}
        onUpdated={() => {}}
      />,
    );
    expect(screen.getByText(/Referee or Organizer role is required/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Goal PHN/i })).toBeNull();

    // 2. Referee unlocks live Goal, Penalty Shootout (knockout tied 2-2), and Undo event
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ match: liveMatch, undoneEventId: 'ev-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const onUpdated = vi.fn();

    rerender(
      <MatchOperatorModal
        match={liveMatch}
        teams={[TEAM_A, TEAM_B]}
        userRole="referee"
        onRequireLogin={onRequireLogin}
        onClose={() => {}}
        onUpdated={onUpdated}
      />,
    );

    expect(screen.getByText(/Knockout Draw — Penalty Shootout Controls/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Undo goal event/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/v1/matches/match-1/events/ev-1'),
        expect.objectContaining({ method: 'DELETE' }),
      );
      expect(onUpdated).toHaveBeenCalled();
    });
  });

  it('PitchScheduleBoard displays 409 Conflict alert when rescheduling onto a booked pitch', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ message: 'Pitch "Pitch A" is already booked by Group A · R1' }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <PitchScheduleBoard
        pitches={['Pitch A', 'Pitch B']}
        matches={[SAMPLE_MATCH]}
        userRole="organizer"
        onSelectMatch={() => {}}
        onRescheduled={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Reschedule/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Schedule/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Pitch "Pitch A" is already booked');
    });
  });

  it('PosterStudio switches smoothly across all 3 Satori templates (matchday, bracket, match)', () => {
    render(<PosterStudio slug="hung-yen-cup" matches={[SAMPLE_MATCH]} posterNonce={5} />);

    const img = screen.getByTestId('poster-preview-img') as HTMLImageElement;
    expect(img.src).toContain('template=matchday');

    fireEvent.click(screen.getByRole('button', { name: /Knockout & Champion/i }));
    expect(img.src).toContain('template=bracket');

    fireEvent.click(screen.getByRole('button', { name: /Single Match Spotlight/i }));
    expect(img.src).toContain('template=match');
    expect(img.src).toContain('matchId=match-1');
  });
});
