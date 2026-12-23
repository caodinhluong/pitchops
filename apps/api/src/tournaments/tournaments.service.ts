import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { MatchGateway } from '../realtime/match.gateway';
import {
  assignBalancedGroups,
  assignPitchTimeSlots,
  detectScheduleConflicts,
  generateBergerRoundRobin,
  generateKnockoutTree,
  type ScheduledMatchDraft,
} from '../engine/scheduler';
import {
  computeStandings,
  computeSuspensions,
  computeTopScorers,
  type StandingRow,
} from '../engine/standings';
import { recomputeMatchStateFromEvents } from '../engine/match-ledger';
import { buildStandingsCsv, buildTournamentIcs } from '../engine/calendar';

export interface CreateTournamentInput {
  name: string;
  sport?: 'football' | 'pickleball' | 'badminton';
  format?: 'round_robin' | 'knockout' | 'group_knockout';
  pitches?: string[];
  legs?: 1 | 2;
  thirdPlaceMatch?: boolean;
  yellowCardSuspensionLimit?: number;
  matchDurationMin?: number;
  breakMin?: number;
  winPoints?: number;
  drawPoints?: number;
  startDate?: string;
  teams: Array<{
    name: string;
    shortCode?: string;
    color?: string;
    players?: Array<{ name: string; jerseyNumber?: number; position?: string }>;
  }>;
}

export interface RecordEventInput {
  type:
    | 'kickoff'
    | 'halftime'
    | 'second_half'
    | 'goal'
    | 'own_goal'
    | 'yellow_card'
    | 'red_card'
    | 'penalty_scored'
    | 'penalty_missed'
    | 'fulltime'
    | 'note';
  teamId?: string;
  playerName?: string;
  assistPlayerName?: string;
  minute?: number;
  note?: string;
  winnerTeamId?: string;
  homePenaltyScore?: number;
  awayPenaltyScore?: number;
}

const PALETTE = [
  '#10b981',
  '#38bdf8',
  '#f59e0b',
  '#f43f5e',
  '#a855f7',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
];

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'cup'
  );
}

@Injectable()
export class TournamentsService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MatchGateway) private readonly gateway: MatchGateway,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async onModuleInit() {
    if (process.env.AUTO_SEED === 'true') {
      await this.seedDemoTournament();
    }
  }

  async listTournaments() {
    const items = await this.prisma.tournament.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { teams: true, matches: true } },
        matches: { select: { status: true } },
      },
    });
    return items.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      sport: t.sport,
      format: t.format,
      status: t.status,
      legs: t.legs,
      thirdPlaceMatch: t.thirdPlaceMatch,
      yellowCardSuspensionLimit: t.yellowCardSuspensionLimit,
      pitches: t.pitches as string[],
      matchDurationMin: t.matchDurationMin,
      breakMin: t.breakMin,
      startDate: t.startDate,
      createdAt: t.createdAt,
      teamCount: t._count.teams,
      matchCount: t._count.matches,
      liveCount: t.matches.filter((m) =>
        ['live', 'halftime', 'penalties'].includes(m.status),
      ).length,
      finishedCount: t.matches.filter((m) => m.status === 'finished').length,
    }));
  }

  async createTournament(input: CreateTournamentInput, actorEmail = 'system') {
    if (!input.teams || input.teams.length < 2) {
      throw new BadRequestException('Tournament requires at least 2 teams');
    }
    const format = input.format ?? 'group_knockout';
    if (format === 'group_knockout' && input.teams.length < 4) {
      throw new BadRequestException('Group + Knockout format requires at least 4 teams');
    }

    const baseSlug = slugify(input.name);
    const existingSlug = await this.prisma.tournament.findUnique({ where: { slug: baseSlug } });
    const slug = existingSlug ? `${baseSlug}-${Date.now().toString(36).slice(-4)}` : baseSlug;
    const pitches = input.pitches?.length ? input.pitches : ['Pitch A', 'Pitch B'];
    const startTime = input.startDate ? new Date(input.startDate) : new Date();
    const matchDurationMin = input.matchDurationMin ?? 40;
    const breakMin = input.breakMin ?? 10;
    const legs: 1 | 2 = input.legs === 2 ? 2 : 1;
    const thirdPlaceMatch = input.thirdPlaceMatch ?? true;
    const yellowLimit = input.yellowCardSuspensionLimit ?? 2;

    const tournament = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tournament.create({
        data: {
          name: input.name,
          slug,
          sport: input.sport ?? 'football',
          format,
          status: 'active',
          pitches,
          legs,
          thirdPlaceMatch,
          yellowCardSuspensionLimit: yellowLimit,
          matchDurationMin,
          breakMin,
          winPoints: input.winPoints ?? 3,
          drawPoints: input.drawPoints ?? 1,
          startDate: startTime,
        },
      });

      const createdTeams = [];
      for (let i = 0; i < input.teams.length; i++) {
        const t = input.teams[i]!;
        const code =
          (t.shortCode || t.name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3)).toUpperCase() ||
          `T${i + 1}`;
        const team = await tx.team.create({
          data: {
            tournamentId: created.id,
            name: t.name.trim(),
            shortCode: code,
            color: t.color || PALETTE[i % PALETTE.length]!,
            seed: i + 1,
          },
        });
        if (t.players?.length) {
          await tx.player.createMany({
            data: t.players.map((p, idx) => ({
              teamId: team.id,
              name: p.name.trim(),
              jerseyNumber: p.jerseyNumber ?? idx + 1,
              position: p.position || 'MID',
            })),
          });
        }
        createdTeams.push(team);
      }

      const drafts: ScheduledMatchDraft[] = [];

      if (format === 'round_robin') {
        drafts.push(
          ...generateBergerRoundRobin(
            createdTeams.map((t) => ({ id: t.id, name: t.name, seed: t.seed })),
            null,
            legs,
          ),
        );
      } else if (format === 'knockout') {
        drafts.push(
          ...generateKnockoutTree(
            createdTeams.map((t) => ({ id: t.id, name: t.name, seed: t.seed })),
            thirdPlaceMatch,
          ),
        );
      } else {
        const groupCount = createdTeams.length >= 8 ? Math.floor(createdTeams.length / 4) : 2;
        const grouped = assignBalancedGroups(
          createdTeams.map((t) => ({ id: t.id, name: t.name, seed: t.seed })),
          groupCount,
        );
        for (const [groupName, groupTeams] of grouped.entries()) {
          for (const gt of groupTeams) {
            await tx.team.update({
              where: { id: gt.id },
              data: { groupName },
            });
          }
          drafts.push(...generateBergerRoundRobin(groupTeams, groupName, legs));
        }
      }

      const scheduled = assignPitchTimeSlots(drafts, {
        pitches,
        startTime,
        matchDurationMin,
        breakMin,
        minRestSlots: 1,
      });

      await this.persistScheduledDrafts(tx, created.id, scheduled);
      return created;
    });

    if (actorEmail !== 'system') {
      await this.auth.recordAudit(actorEmail, 'tournament.created', 'tournament', tournament.id, {
        name: tournament.name,
        format: tournament.format,
        legs,
        teamCount: input.teams.length,
      });
    }
    return tournament;
  }

  private async persistScheduledDrafts(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    tournamentId: string,
    drafts: ScheduledMatchDraft[],
  ) {
    const idByTemp = new Map<string, string>();
    for (const d of drafts) {
      const isBye =
        d.stage === 'knockout' &&
        d.roundNumber === 1 &&
        !d.isThirdPlace &&
        ((d.homeTeamId && !d.awayTeamId) || (!d.homeTeamId && d.awayTeamId));

      const created = await tx.match.create({
        data: {
          tournamentId,
          stage: d.stage,
          groupName: d.groupName,
          roundNumber: d.roundNumber,
          matchOrder: d.matchOrder,
          label: d.label,
          homeTeamId: d.homeTeamId,
          awayTeamId: d.awayTeamId,
          isThirdPlace: Boolean(d.isThirdPlace),
          status: isBye ? 'finished' : 'scheduled',
          winnerTeamId: isBye ? (d.homeTeamId ?? d.awayTeamId) : null,
          pitch: d.pitch ?? null,
          scheduledAt: d.scheduledAt ?? null,
        },
      });
      idByTemp.set(d.tempId, created.id);
    }

    for (const d of drafts) {
      const id = idByTemp.get(d.tempId);
      if (!id) continue;
      const nextId = d.nextTempId ? idByTemp.get(d.nextTempId) : undefined;
      const loserNextId = d.loserNextTempId ? idByTemp.get(d.loserNextTempId) : undefined;
      if (nextId || loserNextId) {
        await tx.match.update({
          where: { id },
          data: {
            nextMatchId: nextId ?? null,
            nextSlot: nextId ? d.nextSlot : null,
            loserNextMatchId: loserNextId ?? null,
            loserNextSlot: loserNextId ? (d.loserNextSlot ?? null) : null,
          },
        });
      }
    }
  }

  async getTournamentView(idOrSlug: string) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
    const tournament = await this.prisma.tournament.findFirst({
      where: isUuid ? { id: idOrSlug } : { slug: idOrSlug },
      include: {
        teams: {
          orderBy: [{ groupName: 'asc' }, { seed: 'asc' }],
          include: {
            players: { orderBy: [{ jerseyNumber: 'asc' }, { name: 'asc' }] },
          },
        },
        matches: {
          orderBy: [{ stage: 'asc' }, { roundNumber: 'asc' }, { matchOrder: 'asc' }],
          include: {
            homeTeam: true,
            awayTeam: true,
            winnerTeam: true,
            events: { orderBy: [{ createdAt: 'asc' }, { minute: 'asc' }] },
          },
        },
      },
    });
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    const groupNames = Array.from(
      new Set(tournament.teams.map((t) => t.groupName ?? 'League')),
    ).sort();

    const groupMatches = tournament.matches.filter((m) => m.stage === 'group');
    const standingsByGroup: Record<string, StandingRow[]> = {};
    for (const g of groupNames) {
      const gTeams = tournament.teams.filter((t) => (t.groupName ?? 'League') === g);
      const gMatches = groupMatches.filter((m) => (m.groupName ?? 'League') === g);
      standingsByGroup[g] = computeStandings(gTeams, gMatches, {
        winPoints: tournament.winPoints,
        drawPoints: tournament.drawPoints,
      });
    }

    const allEvents = tournament.matches.flatMap((m) =>
      m.events.map((e) => ({ ...e, matchId: m.id })),
    );
    const topScorers = computeTopScorers(allEvents, tournament.teams);
    const suspensions = computeSuspensions(
      allEvents,
      tournament.teams,
      tournament.yellowCardSuspensionLimit,
    );
    const knockoutMatches = tournament.matches.filter((m) => m.stage === 'knockout');
    const finalMatch = knockoutMatches.find(
      (m) => !m.isThirdPlace && !m.nextMatchId && m.status === 'finished',
    );
    const championTeam = finalMatch?.winnerTeam ?? null;

    return {
      tournament: {
        id: tournament.id,
        name: tournament.name,
        slug: tournament.slug,
        sport: tournament.sport,
        format: tournament.format,
        status: tournament.status,
        legs: tournament.legs,
        thirdPlaceMatch: tournament.thirdPlaceMatch,
        yellowCardSuspensionLimit: tournament.yellowCardSuspensionLimit,
        pitches: tournament.pitches as string[],
        matchDurationMin: tournament.matchDurationMin,
        breakMin: tournament.breakMin,
        winPoints: tournament.winPoints,
        drawPoints: tournament.drawPoints,
        startDate: tournament.startDate,
      },
      teams: tournament.teams,
      standingsByGroup,
      topScorers,
      suspensions,
      matches: tournament.matches,
      knockoutMatches,
      championTeam,
      spectatorsOnline: this.gateway.getSpectatorCount(tournament.id),
      canAdvanceKnockout:
        tournament.format === 'group_knockout' &&
        knockoutMatches.length === 0 &&
        groupMatches.length > 0 &&
        groupMatches.every((m) => m.status === 'finished'),
    };
  }

  /**
   * Race-free event recording under PostgreSQL FOR UPDATE row lock.
   * Recomputes entire match state deterministically from the MatchEvent ledger,
   * auto-promotes Knockout winners (and Semifinal losers to 3rd-place playoff),
   * and broadcasts realtime Socket.IO updates across Redis Pub/Sub.
   */
  async recordMatchEvent(matchId: string, input: RecordEventInput, actorEmail = 'referee') {
    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException('Match not found');

      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw new NotFoundException('Match not found');

      if (!match.homeTeamId || !match.awayTeamId) {
        throw new BadRequestException('Cannot record events before both teams are assigned');
      }

      // Encode explicit penalty shootout totals / winner into fulltime note for deterministic replay
      let note = input.note?.trim() || null;
      if (input.type === 'fulltime') {
        const parts: string[] = note ? [note] : [];
        if (
          typeof input.homePenaltyScore === 'number' &&
          typeof input.awayPenaltyScore === 'number'
        ) {
          parts.push(`pen:${input.homePenaltyScore}-${input.awayPenaltyScore}`);
        }
        if (input.winnerTeamId) {
          parts.push(`winner:${input.winnerTeamId}`);
        }
        note = parts.join(' | ') || null;
      }

      const event = await tx.matchEvent.create({
        data: {
          matchId,
          teamId: input.teamId ?? null,
          type: input.type,
          playerName: input.playerName?.trim() || null,
          assistPlayerName: input.assistPlayerName?.trim() || null,
          minute: input.minute ?? 0,
          note,
        },
      });

      const allEvents = await tx.matchEvent.findMany({
        where: { matchId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });

      const state = recomputeMatchStateFromEvents(
        {
          stage: match.stage,
          homeTeamId: match.homeTeamId,
          awayTeamId: match.awayTeamId,
        },
        allEvents,
        input.winnerTeamId,
      );

      const updatedMatch = await tx.match.update({
        where: { id: matchId },
        data: {
          homeScore: state.homeScore,
          awayScore: state.awayScore,
          homePenaltyScore: state.homePenaltyScore,
          awayPenaltyScore: state.awayPenaltyScore,
          homeYellowCards: state.homeYellowCards,
          awayYellowCards: state.awayYellowCards,
          homeRedCards: state.homeRedCards,
          awayRedCards: state.awayRedCards,
          status: state.status,
          startedAt: state.startedAt ?? match.startedAt,
          finishedAt: state.finishedAt,
          winnerTeamId: state.winnerTeamId,
        },
        include: {
          homeTeam: true,
          awayTeam: true,
          winnerTeam: true,
          events: { orderBy: [{ createdAt: 'asc' }, { minute: 'asc' }] },
        },
      });

      let bracketUpdated = false;
      if (state.status === 'finished' && state.winnerTeamId) {
        if (match.nextMatchId && match.nextSlot) {
          await tx.match.update({
            where: { id: match.nextMatchId },
            data:
              match.nextSlot === 'home'
                ? { homeTeamId: state.winnerTeamId }
                : { awayTeamId: state.winnerTeamId },
          });
          bracketUpdated = true;
        }
        if (match.loserNextMatchId && match.loserNextSlot && state.loserTeamId) {
          await tx.match.update({
            where: { id: match.loserNextMatchId },
            data:
              match.loserNextSlot === 'home'
                ? { homeTeamId: state.loserTeamId }
                : { awayTeamId: state.loserTeamId },
          });
          bracketUpdated = true;
        }
        // Crown tournament completed when Final finishes
        if (match.stage === 'knockout' && !match.isThirdPlace && !match.nextMatchId) {
          await tx.tournament.update({
            where: { id: match.tournamentId },
            data: { status: 'completed' },
          });
          bracketUpdated = true;
        }
      }

      return {
        event,
        match: updatedMatch,
        bracketUpdated,
        autoRedCardPlayers: state.autoRedCardPlayers,
      };
    });

    if (['fulltime', 'red_card', 'penalty_scored'].includes(input.type)) {
      await this.auth.recordAudit(actorEmail, `match.${input.type}`, 'match', matchId, {
        homeScore: result.match.homeScore,
        awayScore: result.match.awayScore,
        homePenaltyScore: result.match.homePenaltyScore,
        awayPenaltyScore: result.match.awayPenaltyScore,
      });
    }

    const view = await this.getTournamentView(result.match.tournamentId);
    this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'match:updated', {
      match: result.match,
      event: result.event,
    });
    this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'standings:updated', {
      standingsByGroup: view.standingsByGroup,
      topScorers: view.topScorers,
      suspensions: view.suspensions,
      canAdvanceKnockout: view.canAdvanceKnockout,
    });
    if (result.bracketUpdated) {
      this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'bracket:updated', {
        knockoutMatches: view.knockoutMatches,
        championTeam: view.championTeam,
      });
    }

    return result;
  }

  /**
   * 1-Click Event-Sourced Undo under PostgreSQL FOR UPDATE row lock.
   * Deletes the selected event, deterministically replays all remaining events,
   * and cleanly clears downstream Knockout slots if a finished match is reopened.
   */
  async undoMatchEvent(matchId: string, eventId: string, actorEmail = 'referee') {
    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException('Match not found');

      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw new NotFoundException('Match not found');

      const targetEvent = await tx.matchEvent.findFirst({
        where: { id: eventId, matchId },
      });
      if (!targetEvent) {
        throw new NotFoundException('Match event not found');
      }

      const wasFinished = match.status === 'finished';

      await tx.matchEvent.delete({ where: { id: eventId } });

      const remainingEvents = await tx.matchEvent.findMany({
        where: { matchId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });

      const state = recomputeMatchStateFromEvents(
        {
          stage: match.stage,
          homeTeamId: match.homeTeamId,
          awayTeamId: match.awayTeamId,
        },
        remainingEvents,
      );

      const updatedMatch = await tx.match.update({
        where: { id: matchId },
        data: {
          homeScore: state.homeScore,
          awayScore: state.awayScore,
          homePenaltyScore: state.homePenaltyScore,
          awayPenaltyScore: state.awayPenaltyScore,
          homeYellowCards: state.homeYellowCards,
          awayYellowCards: state.awayYellowCards,
          homeRedCards: state.homeRedCards,
          awayRedCards: state.awayRedCards,
          status: state.status,
          startedAt: state.startedAt,
          finishedAt: state.finishedAt,
          winnerTeamId: state.winnerTeamId,
        },
        include: {
          homeTeam: true,
          awayTeam: true,
          winnerTeam: true,
          events: { orderBy: [{ createdAt: 'asc' }, { minute: 'asc' }] },
        },
      });

      let bracketUpdated = false;
      if (wasFinished && state.status !== 'finished') {
        if (match.nextMatchId && match.nextSlot) {
          const downstream = await tx.match.findUnique({ where: { id: match.nextMatchId } });
          if (downstream && downstream.status === 'scheduled') {
            await tx.match.update({
              where: { id: downstream.id },
              data: match.nextSlot === 'home' ? { homeTeamId: null } : { awayTeamId: null },
            });
            bracketUpdated = true;
          }
        }
        if (match.loserNextMatchId && match.loserNextSlot) {
          const downstreamLoser = await tx.match.findUnique({
            where: { id: match.loserNextMatchId },
          });
          if (downstreamLoser && downstreamLoser.status === 'scheduled') {
            await tx.match.update({
              where: { id: downstreamLoser.id },
              data:
                match.loserNextSlot === 'home' ? { homeTeamId: null } : { awayTeamId: null },
            });
            bracketUpdated = true;
          }
        }
        if (match.stage === 'knockout' && !match.isThirdPlace && !match.nextMatchId) {
          await tx.tournament.update({
            where: { id: match.tournamentId },
            data: { status: 'active' },
          });
          bracketUpdated = true;
        }
      }

      return { undoneEventId: eventId, match: updatedMatch, bracketUpdated };
    });

    await this.auth.recordAudit(actorEmail, 'match.event_undone', 'match', matchId, {
      undoneEventId: eventId,
      score: `${result.match.homeScore}-${result.match.awayScore}`,
    });

    const view = await this.getTournamentView(result.match.tournamentId);
    this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'match:updated', {
      match: result.match,
      undoneEventId: eventId,
    });
    this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'standings:updated', {
      standingsByGroup: view.standingsByGroup,
      topScorers: view.topScorers,
      suspensions: view.suspensions,
      canAdvanceKnockout: view.canAdvanceKnockout,
    });
    if (result.bracketUpdated) {
      this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'bracket:updated', {
        knockoutMatches: view.knockoutMatches,
        championTeam: view.championTeam,
      });
    }

    return result;
  }

  /**
   * Conflict-checked match rescheduling serialized by PostgreSQL advisory lock per tournament.
   * Rejects overlapping Pitch bookings or Team double-bookings with HTTP 409 Conflict.
   */
  async rescheduleMatch(
    matchId: string,
    input: { pitch: string; scheduledAt: string },
    actorEmail = 'organizer',
  ) {
    const newDate = new Date(input.scheduledAt);
    if (Number.isNaN(newDate.getTime())) {
      throw new BadRequestException('Invalid scheduledAt timestamp');
    }
    const pitch = input.pitch.trim();
    if (!pitch) {
      throw new BadRequestException('Pitch name is required');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const target = await tx.match.findUnique({ where: { id: matchId } });
      if (!target) throw new NotFoundException('Match not found');

      // Serialize concurrent reschedules within the same tournament
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${target.tournamentId}))`;

      const tournament = await tx.tournament.findUnique({
        where: { id: target.tournamentId },
      });
      if (!tournament) throw new NotFoundException('Tournament not found');

      const existing = await tx.match.findMany({
        where: { tournamentId: target.tournamentId },
        select: {
          id: true,
          label: true,
          pitch: true,
          scheduledAt: true,
          homeTeamId: true,
          awayTeamId: true,
          status: true,
        },
      });

      const conflicts = detectScheduleConflicts(
        {
          matchId: target.id,
          pitch,
          scheduledAt: newDate,
          homeTeamId: target.homeTeamId,
          awayTeamId: target.awayTeamId,
        },
        existing,
        tournament.matchDurationMin,
        tournament.breakMin,
      );

      if (conflicts.length > 0) {
        throw new ConflictException({
          message: conflicts[0]!.detail,
          conflicts,
        });
      }

      const pitches = Array.isArray(tournament.pitches) ? (tournament.pitches as string[]) : [];
      if (!pitches.some((p) => p.toLowerCase() === pitch.toLowerCase())) {
        await tx.tournament.update({
          where: { id: tournament.id },
          data: { pitches: [...pitches, pitch] },
        });
      }

      return tx.match.update({
        where: { id: matchId },
        data: { pitch, scheduledAt: newDate },
        include: {
          homeTeam: true,
          awayTeam: true,
          winnerTeam: true,
          events: { orderBy: [{ createdAt: 'asc' }, { minute: 'asc' }] },
        },
      });
    });

    await this.auth.recordAudit(actorEmail, 'match.rescheduled', 'match', matchId, {
      pitch,
      scheduledAt: newDate.toISOString(),
    });

    this.gateway.broadcastTournamentUpdate(updated.tournamentId, 'schedule:updated', {
      match: updated,
    });

    return { match: updated };
  }

  async addPlayer(
    tournamentId: string,
    teamId: string,
    input: { name: string; jerseyNumber?: number; position?: string },
    actorEmail = 'organizer',
  ) {
    const team = await this.prisma.team.findFirst({
      where: { id: teamId, tournamentId },
    });
    if (!team) throw new NotFoundException('Team not found in tournament');

    const player = await this.prisma.player.create({
      data: {
        teamId: team.id,
        name: input.name.trim(),
        jerseyNumber: input.jerseyNumber ?? 10,
        position: input.position?.trim().toUpperCase() || 'MID',
      },
    });

    await this.auth.recordAudit(actorEmail, 'roster.player_added', 'player', player.id, {
      teamName: team.name,
      playerName: player.name,
      jerseyNumber: player.jerseyNumber,
    });
    return { player };
  }

  async removePlayer(playerId: string, actorEmail = 'organizer') {
    const player = await this.prisma.player.findUnique({ where: { id: playerId } });
    if (!player) throw new NotFoundException('Player not found');
    await this.prisma.player.delete({ where: { id: playerId } });
    await this.auth.recordAudit(actorEmail, 'roster.player_removed', 'player', playerId, {
      playerName: player.name,
    });
    return { deleted: true, id: playerId };
  }

  async advanceToKnockout(tournamentId: string, actorEmail = 'organizer') {
    const view = await this.getTournamentView(tournamentId);
    if (view.knockoutMatches.length > 0) {
      throw new BadRequestException('Knockout bracket has already been generated');
    }
    const groupKeys = Object.keys(view.standingsByGroup).sort();
    if (groupKeys.length < 2) {
      throw new BadRequestException('At least 2 groups are required for knockout advancement');
    }

    const winners: Array<{ id: string; name: string; seed: number }> = [];
    const runnersUp: Array<{ id: string; name: string; seed: number }> = [];

    for (const g of groupKeys) {
      const rows = view.standingsByGroup[g]!;
      if (rows[0]) winners.push({ id: rows[0].teamId, name: rows[0].teamName, seed: 0 });
      if (rows[1]) runnersUp.push({ id: rows[1].teamId, name: rows[1].teamName, seed: 0 });
    }

    const seeded = [...winners, ...runnersUp].map((t, idx) => ({
      ...t,
      seed: idx + 1,
    }));

    const koDrafts = generateKnockoutTree(seeded, view.tournament.thirdPlaceMatch);
    const pitches = view.tournament.pitches || ['Pitch A', 'Pitch B'];
    const scheduled = assignPitchTimeSlots(koDrafts, {
      pitches,
      startTime: new Date(Date.now() + 30 * 60_000),
      matchDurationMin: view.tournament.matchDurationMin,
      breakMin: view.tournament.breakMin,
      minRestSlots: 1,
    });

    await this.prisma.$transaction(async (tx) => {
      await this.persistScheduledDrafts(tx, tournamentId, scheduled);
    });

    await this.auth.recordAudit(actorEmail, 'knockout.generated', 'tournament', tournamentId, {
      seededTeams: seeded.map((s) => s.name),
      thirdPlaceMatch: view.tournament.thirdPlaceMatch,
    });

    const updated = await this.getTournamentView(tournamentId);
    this.gateway.broadcastTournamentUpdate(tournamentId, 'bracket:updated', {
      knockoutMatches: updated.knockoutMatches,
      championTeam: updated.championTeam,
    });
    return updated;
  }

  async exportCalendarIcs(idOrSlug: string) {
    const view = await this.getTournamentView(idOrSlug);
    return {
      filename: `${view.tournament.slug}.ics`,
      content: buildTournamentIcs(view.tournament, view.matches),
    };
  }

  async exportStandingsCsv(idOrSlug: string) {
    const view = await this.getTournamentView(idOrSlug);
    return {
      filename: `${view.tournament.slug}-standings.csv`,
      content: buildStandingsCsv(view.standingsByGroup),
    };
  }

  async seedDemoTournament() {
    const existing = await this.prisma.tournament.findUnique({
      where: { slug: 'hung-yen-community-cup-2026' },
    });
    if (existing) return existing;

    const created = await this.createTournament({
      name: 'Hung Yen Community Cup 2026',
      sport: 'football',
      format: 'group_knockout',
      legs: 1,
      thirdPlaceMatch: true,
      yellowCardSuspensionLimit: 2,
      pitches: ['Pitch A (Main)', 'Pitch B (Turf)'],
      matchDurationMin: 40,
      breakMin: 10,
      startDate: new Date(Date.now() - 4 * 3600_000).toISOString(),
      teams: [
        {
          name: 'FC Pho Hien',
          shortCode: 'PHN',
          color: '#10b981',
          players: [
            { name: 'Nguyen Minh Quan', jerseyNumber: 9, position: 'FWD' },
            { name: 'Tran Duc Anh', jerseyNumber: 10, position: 'MID' },
            { name: 'Vu Tien Dat', jerseyNumber: 7, position: 'FWD' },
            { name: 'Le Minh Tuan', jerseyNumber: 4, position: 'DEF' },
          ],
        },
        {
          name: 'Ecopark Dragons',
          shortCode: 'ECO',
          color: '#38bdf8',
          players: [
            { name: 'Pham Tuan Kiet', jerseyNumber: 11, position: 'FWD' },
            { name: 'Do Thanh Tung', jerseyNumber: 8, position: 'MID' },
            { name: 'Nguyen Hai Hoang', jerseyNumber: 6, position: 'DEF' },
          ],
        },
        {
          name: 'UTEHY Alumni',
          shortCode: 'UTE',
          color: '#f59e0b',
          players: [
            { name: 'Le Hoang Nam', jerseyNumber: 9, position: 'FWD' },
            { name: 'Hoang Anh Viet', jerseyNumber: 10, position: 'MID' },
            { name: 'Dao Quang Minh', jerseyNumber: 5, position: 'DEF' },
          ],
        },
        {
          name: 'Hung Yen United',
          shortCode: 'HYU',
          color: '#f43f5e',
          players: [
            { name: 'Bui Van Toan', jerseyNumber: 9, position: 'FWD' },
            { name: 'Cao Xuan Duong', jerseyNumber: 7, position: 'MID' },
            { name: 'Tran Van Long', jerseyNumber: 3, position: 'DEF' },
          ],
        },
        {
          name: 'Van Giang City',
          shortCode: 'VGC',
          color: '#a855f7',
          players: [
            { name: 'Do Quang Huy', jerseyNumber: 10, position: 'FWD' },
            { name: 'Nguyen Thanh Binh', jerseyNumber: 8, position: 'MID' },
          ],
        },
        {
          name: 'My Hao Strikers',
          shortCode: 'MHS',
          color: '#06b6d4',
          players: [
            { name: 'Pham Gia Bao', jerseyNumber: 9, position: 'FWD' },
            { name: 'Le Quoc Khanh', jerseyNumber: 6, position: 'DEF' },
          ],
        },
        {
          name: 'Khoai Chau FC',
          shortCode: 'KCF',
          color: '#ec4899',
          players: [
            { name: 'Vu Minh Hieu', jerseyNumber: 11, position: 'FWD' },
            { name: 'Nguyen Duc Thang', jerseyNumber: 4, position: 'DEF' },
          ],
        },
        {
          name: 'An Thi Rovers',
          shortCode: 'ATR',
          color: '#84cc16',
          players: [
            { name: 'Tran Quoc Bao', jerseyNumber: 7, position: 'FWD' },
            { name: 'Hoang Van Cuong', jerseyNumber: 5, position: 'DEF' },
          ],
        },
      ],
    });

    const matches = await this.prisma.match.findMany({
      where: { tournamentId: created.id },
      orderBy: [{ roundNumber: 'asc' }, { matchOrder: 'asc' }],
    });

    const scriptScores: Array<{
      h: number;
      a: number;
      status: 'finished' | 'live';
      scorers: string[];
      assists?: string[];
      yellowPlayer?: string;
    }> = [
      {
        h: 2,
        a: 1,
        status: 'finished',
        scorers: ['Nguyen Minh Quan', 'Tran Duc Anh', 'Le Hoang Nam'],
        assists: ['Tran Duc Anh', 'Vu Tien Dat'],
        yellowPlayer: 'Le Minh Tuan',
      },
      {
        h: 1,
        a: 1,
        status: 'finished',
        scorers: ['Pham Tuan Kiet', 'Do Quang Huy'],
        assists: ['Do Thanh Tung'],
        yellowPlayer: 'Nguyen Hai Hoang',
      },
      {
        h: 3,
        a: 0,
        status: 'finished',
        scorers: ['Nguyen Minh Quan', 'Nguyen Minh Quan', 'Vu Tien Dat'],
        assists: ['Tran Duc Anh', 'Vu Tien Dat', 'Nguyen Minh Quan'],
      },
      {
        h: 2,
        a: 2,
        status: 'finished',
        scorers: ['Bui Van Toan', 'Cao Xuan Duong', 'Le Hoang Nam', 'Hoang Anh Viet'],
        yellowPlayer: 'Tran Van Long',
      },
      {
        h: 0,
        a: 2,
        status: 'finished',
        scorers: ['Pham Tuan Kiet', 'Do Thanh Tung'],
      },
      {
        h: 1,
        a: 0,
        status: 'finished',
        scorers: ['Tran Duc Anh'],
        yellowPlayer: 'Le Minh Tuan', // 2nd accumulated yellow -> triggers Suspension Watch!
      },
      {
        h: 2,
        a: 1,
        status: 'finished',
        scorers: ['Vu Tien Dat', 'Nguyen Minh Quan', 'Bui Van Toan'],
        assists: ['Tran Duc Anh'],
      },
      {
        h: 3,
        a: 1,
        status: 'finished',
        scorers: ['Le Hoang Nam', 'Le Hoang Nam', 'Hoang Anh Viet', 'Cao Xuan Duong'],
      },
      {
        h: 1,
        a: 2,
        status: 'finished',
        scorers: ['Do Quang Huy', 'Nguyen Minh Quan', 'Tran Duc Anh'],
      },
      {
        h: 2,
        a: 0,
        status: 'finished',
        scorers: ['Pham Tuan Kiet', 'Do Thanh Tung'],
      },
      // Last 2 group matches: 1 LIVE now and 1 scheduled
      {
        h: 2,
        a: 1,
        status: 'live',
        scorers: ['Nguyen Minh Quan', 'Vu Tien Dat', 'Le Hoang Nam'],
        assists: ['Tran Duc Anh'],
        yellowPlayer: 'Dao Quang Minh',
      },
    ];

    for (let i = 0; i < Math.min(scriptScores.length, matches.length); i++) {
      const m = matches[i]!;
      const sc = scriptScores[i]!;
      if (!m.homeTeamId || !m.awayTeamId) continue;

      const baseStart = new Date(Date.now() - (12 - i) * 1800_000);
      await this.prisma.matchEvent.create({
        data: {
          matchId: m.id,
          type: 'kickoff',
          minute: 0,
          createdAt: baseStart,
        },
      });

      for (let g = 0; g < sc.h; g++) {
        await this.prisma.matchEvent.create({
          data: {
            matchId: m.id,
            teamId: m.homeTeamId,
            type: 'goal',
            playerName: sc.scorers[g] || 'Home Striker',
            assistPlayerName: sc.assists?.[g] || null,
            minute: 12 + g * 11,
            createdAt: new Date(baseStart.getTime() + (12 + g * 11) * 1000),
          },
        });
      }
      for (let g = 0; g < sc.a; g++) {
        await this.prisma.matchEvent.create({
          data: {
            matchId: m.id,
            teamId: m.awayTeamId,
            type: 'goal',
            playerName: sc.scorers[sc.h + g] || 'Away Striker',
            minute: 19 + g * 13,
            createdAt: new Date(baseStart.getTime() + (19 + g * 13) * 1000),
          },
        });
      }
      if (sc.yellowPlayer) {
        await this.prisma.matchEvent.create({
          data: {
            matchId: m.id,
            teamId: m.homeTeamId,
            type: 'yellow_card',
            playerName: sc.yellowPlayer,
            minute: 31,
            createdAt: new Date(baseStart.getTime() + 31_000),
          },
        });
      }
      if (sc.status === 'finished') {
        await this.prisma.matchEvent.create({
          data: {
            matchId: m.id,
            type: 'fulltime',
            minute: 40,
            createdAt: new Date(baseStart.getTime() + 40_000),
          },
        });
      }

      const events = await this.prisma.matchEvent.findMany({
        where: { matchId: m.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const state = recomputeMatchStateFromEvents(
        { stage: m.stage, homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId },
        events,
      );

      await this.prisma.match.update({
        where: { id: m.id },
        data: {
          homeScore: state.homeScore,
          awayScore: state.awayScore,
          homeYellowCards: state.homeYellowCards,
          awayYellowCards: state.awayYellowCards,
          homeRedCards: state.homeRedCards,
          awayRedCards: state.awayRedCards,
          status: state.status,
          startedAt: state.startedAt,
          finishedAt: state.finishedAt,
          winnerTeamId: state.winnerTeamId,
        },
      });
    }

    return created;
  }
}
