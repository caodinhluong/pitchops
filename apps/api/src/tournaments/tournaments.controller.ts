import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, RequireRole } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import type { JwtClaims } from '../auth/auth.utils';
import { PrismaService } from '../prisma/prisma.service';
import { TournamentsService } from './tournaments.service';

const CreateTournamentSchema = z.object({
  name: z.string().trim().min(3).max(120),
  sport: z.enum(['football', 'pickleball', 'badminton']).optional(),
  format: z.enum(['round_robin', 'knockout', 'group_knockout']).optional(),
  pitches: z.array(z.string().trim().min(1)).max(8).optional(),
  legs: z.union([z.literal(1), z.literal(2)]).optional(),
  thirdPlaceMatch: z.boolean().optional(),
  yellowCardSuspensionLimit: z.number().int().min(1).max(10).optional(),
  matchDurationMin: z.number().int().min(10).max(120).optional(),
  breakMin: z.number().int().min(0).max(60).optional(),
  winPoints: z.number().int().min(1).max(5).optional(),
  drawPoints: z.number().int().min(0).max(3).optional(),
  startDate: z.string().datetime().optional(),
  teams: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(80),
        shortCode: z.string().trim().min(2).max(5).optional(),
        color: z.string().max(24).optional(),
        players: z
          .array(
            z.object({
              name: z.string().trim().min(2).max(80),
              jerseyNumber: z.number().int().min(1).max(99).optional(),
              position: z.string().trim().max(12).optional(),
            }),
          )
          .max(30)
          .optional(),
      }),
    )
    .min(2)
    .max(32),
});

const RecordEventSchema = z.object({
  type: z.enum([
    'kickoff',
    'halftime',
    'second_half',
    'goal',
    'own_goal',
    'yellow_card',
    'red_card',
    'penalty_scored',
    'penalty_missed',
    'fulltime',
    'note',
  ]),
  teamId: z.string().uuid().optional(),
  playerName: z.string().trim().max(80).optional(),
  assistPlayerName: z.string().trim().max(80).optional(),
  minute: z.number().int().min(0).max(150).optional(),
  note: z.string().trim().max(200).optional(),
  winnerTeamId: z.string().uuid().optional(),
  homePenaltyScore: z.number().int().min(0).max(30).optional(),
  awayPenaltyScore: z.number().int().min(0).max(30).optional(),
});

const RescheduleMatchSchema = z.object({
  pitch: z.string().trim().min(1).max(60),
  scheduledAt: z.string().datetime(),
});

const AddPlayerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  jerseyNumber: z.number().int().min(1).max(99).optional(),
  position: z.string().trim().max(12).optional(),
});

@ApiTags('PitchOps')
@Controller()
export class TournamentsController {
  constructor(
    @Inject(TournamentsService) private readonly service: TournamentsService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Infrastructure health (PostgreSQL + Socket.IO Redis Pub/Sub)' })
  async health() {
    const [tournaments, users] = await Promise.all([
      this.prisma.tournament.count(),
      this.prisma.user.count(),
    ]);
    return {
      status: 'ok',
      version: '2.0.0',
      postgres: 'connected',
      redisPubSub: Boolean(process.env.REDIS_URL),
      tournaments,
      users,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('v1/tournaments')
  @ApiOperation({ summary: 'List all tournaments with live match counters (Public)' })
  async listTournaments() {
    const tournaments = await this.service.listTournaments();
    return { tournaments };
  }

  @Post('v1/tournaments')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('organizer')
  @ApiOperation({ summary: 'Create tournament and auto-schedule conflict-free fixtures (Organizer)' })
  async createTournament(@Body() body: unknown, @CurrentUser() user: JwtClaims) {
    const parsed = CreateTournamentSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }
    const tournament = await this.service.createTournament(parsed.data, user.email);
    return { tournament };
  }

  @Get('v1/tournaments/:idOrSlug')
  @ApiOperation({ summary: 'Full tournament center: FIFA standings, rosters, suspensions, bracket (Public)' })
  async getTournament(@Param('idOrSlug') idOrSlug: string) {
    return this.service.getTournamentView(idOrSlug);
  }

  @Get('v1/tournaments/:idOrSlug/calendar.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @ApiOperation({ summary: 'Export tournament schedule as RFC-5545 iCalendar (.ics)' })
  async exportCalendar(@Param('idOrSlug') idOrSlug: string, @Res() res: Response) {
    const { filename, content } = await this.service.exportCalendarIcs(idOrSlug);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  }

  @Get('v1/tournaments/:idOrSlug/standings.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Export FIFA standings table as CSV' })
  async exportStandings(@Param('idOrSlug') idOrSlug: string, @Res() res: Response) {
    const { filename, content } = await this.service.exportStandingsCsv(idOrSlug);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  }

  @Post('v1/tournaments/:id/advance-knockout')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('organizer')
  @ApiOperation({ summary: 'Auto-seed top-2 from each group into cross-seeded Knockout Bracket (Organizer)' })
  async advanceKnockout(@Param('id') id: string, @CurrentUser() user: JwtClaims) {
    return this.service.advanceToKnockout(id, user.email);
  }

  @Post('v1/tournaments/:id/teams/:teamId/players')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('organizer')
  @ApiOperation({ summary: 'Add player to team roster (Organizer)' })
  async addPlayer(
    @Param('id') tournamentId: string,
    @Param('teamId') teamId: string,
    @Body() body: unknown,
    @CurrentUser() user: JwtClaims,
  ) {
    const parsed = AddPlayerSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return this.service.addPlayer(tournamentId, teamId, parsed.data, user.email);
  }

  @Delete('v1/players/:playerId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('organizer')
  @ApiOperation({ summary: 'Remove player from roster (Organizer)' })
  async removePlayer(@Param('playerId') playerId: string, @CurrentUser() user: JwtClaims) {
    return this.service.removePlayer(playerId, user.email);
  }

  @Post('v1/matches/:id/events')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('referee')
  @ApiOperation({ summary: 'Record live match event under FOR UPDATE lock & broadcast via Socket.IO (Referee+)' })
  async recordEvent(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: JwtClaims,
  ) {
    const parsed = RecordEventSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }
    return this.service.recordMatchEvent(id, parsed.data, user.email);
  }

  @Delete('v1/matches/:id/events/:eventId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('referee')
  @ApiOperation({ summary: '1-Click Undo event & deterministically recompute match state (Referee+)' })
  async undoEvent(
    @Param('id') id: string,
    @Param('eventId') eventId: string,
    @CurrentUser() user: JwtClaims,
  ) {
    return this.service.undoMatchEvent(id, eventId, user.email);
  }

  @Patch('v1/matches/:id/schedule')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('organizer')
  @ApiOperation({ summary: 'Reschedule match pitch/time with atomic conflict check (Organizer)' })
  async rescheduleMatch(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: JwtClaims,
  ) {
    const parsed = RescheduleMatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }
    return this.service.rescheduleMatch(id, parsed.data, user.email);
  }
}
