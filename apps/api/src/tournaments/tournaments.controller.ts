import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { TournamentsService } from './tournaments.service';

const CreateTournamentSchema = z.object({
  name: z.string().trim().min(3).max(120),
  sport: z.enum(['football', 'pickleball', 'badminton']).optional(),
  format: z.enum(['round_robin', 'knockout', 'group_knockout']).optional(),
  pitches: z.array(z.string().trim().min(1)).max(8).optional(),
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
      }),
    )
    .min(2)
    .max(32),
});

const RecordEventSchema = z.object({
  type: z.enum(['goal', 'own_goal', 'yellow_card', 'red_card', 'kickoff', 'fulltime', 'note']),
  teamId: z.string().uuid().optional(),
  playerName: z.string().trim().max(80).optional(),
  minute: z.number().int().min(0).max(150).optional(),
  note: z.string().trim().max(200).optional(),
  winnerTeamId: z.string().uuid().optional(),
});

@ApiTags('PitchOps')
@Controller()
export class TournamentsController {
  constructor(
    private readonly service: TournamentsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Infrastructure health (PostgreSQL + Socket.IO Redis Pub/Sub)' })
  async health() {
    const count = await this.prisma.tournament.count();
    return {
      status: 'ok',
      postgres: 'connected',
      redisPubSub: Boolean(process.env.REDIS_URL),
      tournaments: count,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('v1/tournaments')
  @ApiOperation({ summary: 'List all tournaments with live match counters' })
  async listTournaments() {
    const tournaments = await this.service.listTournaments();
    return { tournaments };
  }

  @Post('v1/tournaments')
  @ApiOperation({ summary: 'Create tournament and auto-schedule conflict-free pitch fixtures' })
  async createTournament(@Body() body: unknown) {
    const parsed = CreateTournamentSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }
    const tournament = await this.service.createTournament(parsed.data);
    return { tournament };
  }

  @Get('v1/tournaments/:idOrSlug')
  @ApiOperation({ summary: 'Full tournament center: FIFA standings, top scorers, fixtures & SVG bracket' })
  async getTournament(@Param('idOrSlug') idOrSlug: string) {
    return this.service.getTournamentView(idOrSlug);
  }

  @Post('v1/tournaments/:id/advance-knockout')
  @ApiOperation({ summary: 'Auto-seed top-2 from each group into cross-seeded Knockout Bracket (1A vs 2B)' })
  async advanceKnockout(@Param('id') id: string) {
    return this.service.advanceToKnockout(id);
  }

  @Post('v1/matches/:id/events')
  @ApiOperation({ summary: 'Record live match event (goal, card, kickoff, fulltime) & broadcast via Socket.IO' })
  async recordEvent(@Param('id') id: string, @Body() body: unknown) {
    const parsed = RecordEventSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }
    return this.service.recordMatchEvent(id, parsed.data);
  }
}
