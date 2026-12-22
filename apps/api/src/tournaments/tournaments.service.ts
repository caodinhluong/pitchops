import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MatchGateway } from '../realtime/match.gateway';
import {
  assignBalancedGroups,
  assignPitchTimeSlots,
  generateBergerRoundRobin,
  generateKnockoutTree,
  type ScheduledMatchDraft,
} from '../engine/scheduler';
import {
  computeStandings,
  computeTopScorers,
  type StandingRow,
} from '../engine/standings';

export interface CreateTournamentInput {
  name: string;
  sport?: 'football' | 'pickleball' | 'badminton';
  format?: 'round_robin' | 'knockout' | 'group_knockout';
  pitches?: string[];
  matchDurationMin?: number;
  breakMin?: number;
  winPoints?: number;
  drawPoints?: number;
  startDate?: string;
  teams: Array<{ name: string; shortCode?: string; color?: string }>;
}

export interface RecordEventInput {
  type: 'goal' | 'own_goal' | 'yellow_card' | 'red_card' | 'kickoff' | 'fulltime' | 'note';
  teamId?: string;
  playerName?: string;
  minute?: number;
  note?: string;
  winnerTeamId?: string; // Used if knockout match ends in a draw (penalties)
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
    private readonly prisma: PrismaService,
    private readonly gateway: MatchGateway,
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
      pitches: t.pitches as string[],
      matchDurationMin: t.matchDurationMin,
      breakMin: t.breakMin,
      startDate: t.startDate,
      createdAt: t.createdAt,
      teamCount: t._count.teams,
      matchCount: t._count.matches,
      liveCount: t.matches.filter((m) => m.status === 'live').length,
      finishedCount: t.matches.filter((m) => m.status === 'finished').length,
    }));
  }

  async createTournament(input: CreateTournamentInput) {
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

    return this.prisma.$transaction(async (tx) => {
      const tournament = await tx.tournament.create({
        data: {
          name: input.name,
          slug,
          sport: input.sport ?? 'football',
          format,
          status: 'active',
          pitches,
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
            tournamentId: tournament.id,
            name: t.name.trim(),
            shortCode: code,
            color: t.color || PALETTE[i % PALETTE.length]!,
            seed: i + 1,
          },
        });
        createdTeams.push(team);
      }

      const drafts: ScheduledMatchDraft[] = [];

      if (format === 'round_robin') {
        drafts.push(
          ...generateBergerRoundRobin(
            createdTeams.map((t) => ({ id: t.id, name: t.name, seed: t.seed })),
            null,
          ),
        );
      } else if (format === 'knockout') {
        drafts.push(
          ...generateKnockoutTree(
            createdTeams.map((t) => ({ id: t.id, name: t.name, seed: t.seed })),
          ),
        );
      } else {
        // group_knockout: split into balanced groups of ~4 teams each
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
          drafts.push(...generateBergerRoundRobin(groupTeams, groupName));
        }
      }

      const scheduled = assignPitchTimeSlots(drafts, {
        pitches,
        startTime,
        matchDurationMin,
        breakMin,
        minRestSlots: 1,
      });

      await this.persistScheduledDrafts(tx, tournament.id, scheduled);
      return tournament;
    });
  }

  private async persistScheduledDrafts(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    tournamentId: string,
    drafts: ScheduledMatchDraft[],
  ) {
    // First pass: create match rows without nextMatchId
    const idByTemp = new Map<string, string>();
    for (const d of drafts) {
      const isBye =
        d.stage === 'knockout' &&
        d.roundNumber === 1 &&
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
          status: isBye ? 'finished' : 'scheduled',
          winnerTeamId: isBye ? (d.homeTeamId ?? d.awayTeamId) : null,
          pitch: d.pitch ?? null,
          scheduledAt: d.scheduledAt ?? null,
        },
      });
      idByTemp.set(d.tempId, created.id);
    }

    // Second pass: link knockout nextMatchId + nextSlot pointers
    for (const d of drafts) {
      if (!d.nextTempId) continue;
      const id = idByTemp.get(d.tempId);
      const nextId = idByTemp.get(d.nextTempId);
      if (id && nextId) {
        await tx.match.update({
          where: { id },
          data: { nextMatchId: nextId, nextSlot: d.nextSlot },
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
        teams: { orderBy: [{ groupName: 'asc' }, { seed: 'asc' }] },
        matches: {
          orderBy: [{ stage: 'asc' }, { roundNumber: 'asc' }, { matchOrder: 'asc' }],
          include: {
            homeTeam: true,
            awayTeam: true,
            winnerTeam: true,
            events: { orderBy: [{ minute: 'asc' }, { createdAt: 'asc' }] },
          },
        },
      },
    });
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    // Group standings by groupName (or 'League' for round_robin)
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

    const allEvents = tournament.matches.flatMap((m) => m.events);
    const topScorers = computeTopScorers(allEvents, tournament.teams);
    const knockoutMatches = tournament.matches.filter((m) => m.stage === 'knockout');

    return {
      tournament: {
        id: tournament.id,
        name: tournament.name,
        slug: tournament.slug,
        sport: tournament.sport,
        format: tournament.format,
        status: tournament.status,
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
      matches: tournament.matches,
      knockoutMatches,
      canAdvanceKnockout:
        tournament.format === 'group_knockout' &&
        knockoutMatches.length === 0 &&
        groupMatches.length > 0 &&
        groupMatches.every((m) => m.status === 'finished'),
    };
  }

  /**
   * Records a match event inside a transaction, updates score/cards/status,
   * automatically propagates knockout winners into nextMatchId, and broadcasts
   * realtime updates via Socket.IO + Redis Pub/Sub!
   */
  async recordMatchEvent(matchId: string, input: RecordEventInput) {
    const result = await this.prisma.$transaction(async (tx) => {
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw new NotFoundException('Match not found');

      if (!match.homeTeamId || !match.awayTeamId) {
        throw new BadRequestException('Cannot record events before both teams are assigned');
      }

      const event = await tx.matchEvent.create({
        data: {
          matchId,
          teamId: input.teamId ?? null,
          type: input.type,
          playerName: input.playerName?.trim() || null,
          minute: input.minute ?? 0,
          note: input.note?.trim() || null,
        },
      });

      let homeScore = match.homeScore;
      let awayScore = match.awayScore;
      let homeYellow = match.homeYellowCards;
      let awayYellow = match.awayYellowCards;
      let homeRed = match.homeRedCards;
      let awayRed = match.awayRedCards;
      let status = match.status;
      let startedAt = match.startedAt;
      let finishedAt = match.finishedAt;
      let winnerTeamId = match.winnerTeamId;

      const isHome = input.teamId === match.homeTeamId;
      const isAway = input.teamId === match.awayTeamId;

      switch (input.type) {
        case 'kickoff':
          status = 'live';
          startedAt = startedAt ?? new Date();
          break;
        case 'goal':
          if (status === 'scheduled') {
            status = 'live';
            startedAt = startedAt ?? new Date();
          }
          if (isHome) homeScore += 1;
          else if (isAway) awayScore += 1;
          break;
        case 'own_goal':
          if (status === 'scheduled') status = 'live';
          if (isHome) awayScore += 1;
          else if (isAway) homeScore += 1;
          break;
        case 'yellow_card':
          if (isHome) homeYellow += 1;
          else if (isAway) awayYellow += 1;
          break;
        case 'red_card':
          if (isHome) homeRed += 1;
          else if (isAway) awayRed += 1;
          break;
        case 'fulltime':
          status = 'finished';
          finishedAt = new Date();
          if (homeScore > awayScore) {
            winnerTeamId = match.homeTeamId;
          } else if (awayScore > homeScore) {
            winnerTeamId = match.awayTeamId;
          } else if (match.stage === 'knockout') {
            winnerTeamId = input.winnerTeamId || match.homeTeamId;
          } else {
            winnerTeamId = null;
          }
          break;
        case 'note':
          break;
      }

      const updatedMatch = await tx.match.update({
        where: { id: matchId },
        data: {
          homeScore,
          awayScore,
          homeYellowCards: homeYellow,
          awayYellowCards: awayYellow,
          homeRedCards: homeRed,
          awayRedCards: awayRed,
          status,
          startedAt,
          finishedAt,
          winnerTeamId,
        },
        include: {
          homeTeam: true,
          awayTeam: true,
          winnerTeam: true,
          events: { orderBy: [{ minute: 'asc' }, { createdAt: 'asc' }] },
        },
      });

      // Automatically propagate knockout winner to next round bracket slot!
      let bracketUpdated = false;
      if (status === 'finished' && winnerTeamId && match.nextMatchId && match.nextSlot) {
        await tx.match.update({
          where: { id: match.nextMatchId },
          data:
            match.nextSlot === 'home'
              ? { homeTeamId: winnerTeamId }
              : { awayTeamId: winnerTeamId },
        });
        bracketUpdated = true;
      }

      return { event, match: updatedMatch, bracketUpdated };
    });

    const view = await this.getTournamentView(result.match.tournamentId);
    this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'match:updated', {
      match: result.match,
      event: result.event,
    });
    this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'standings:updated', {
      standingsByGroup: view.standingsByGroup,
      topScorers: view.topScorers,
      canAdvanceKnockout: view.canAdvanceKnockout,
    });
    if (result.bracketUpdated) {
      this.gateway.broadcastTournamentUpdate(result.match.tournamentId, 'bracket:updated', {
        knockoutMatches: view.knockoutMatches,
      });
    }

    return result;
  }

  /**
   * Generates the Knockout Stage automatically from final Group Standings:
   * Cross-seeds 1A vs 2B and 1B vs 2A (so top seeds from the same group only rematch in the Final).
   */
  async advanceToKnockout(tournamentId: string) {
    const view = await this.getTournamentView(tournamentId);
    if (view.knockoutMatches.length > 0) {
      throw new BadRequestException('Knockout bracket has already been generated');
    }
    const groupKeys = Object.keys(view.standingsByGroup).sort();
    if (groupKeys.length < 2) {
      throw new BadRequestException('At least 2 groups are required for knockout advancement');
    }

    // Cross-seed top 2 from each group: for 2 groups -> seed order [1A, 1B, 2A, 2B]
    // Standard 4-team bracket pairs (1 vs 4 -> 1A vs 2B) and (2 vs 3 -> 1B vs 2A)!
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

    const koDrafts = generateKnockoutTree(seeded);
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

    const updated = await this.getTournamentView(tournamentId);
    this.gateway.broadcastTournamentUpdate(tournamentId, 'bracket:updated', {
      knockoutMatches: updated.knockoutMatches,
    });
    return updated;
  }

  /**
   * Seeds "Hung Yen Community Cup 2026" — 8 grassroots teams across Groups A & B
   * with finished matches, top scorers, fair-play cards, and 1 LIVE match in progress.
   */
  async seedDemoTournament() {
    const existing = await this.prisma.tournament.findUnique({
      where: { slug: 'hung-yen-community-cup-2026' },
    });
    if (existing) return existing;

    const created = await this.createTournament({
      name: 'Hung Yen Community Cup 2026',
      sport: 'football',
      format: 'group_knockout',
      pitches: ['Pitch A (Main)', 'Pitch B (Turf)'],
      matchDurationMin: 40,
      breakMin: 10,
      startDate: new Date(Date.now() - 4 * 3600_000).toISOString(),
      teams: [
        { name: 'FC Pho Hien', shortCode: 'PHN', color: '#10b981' },
        { name: 'Ecopark Dragons', shortCode: 'ECO', color: '#38bdf8' },
        { name: 'UTEHY Alumni', shortCode: 'UTE', color: '#f59e0b' },
        { name: 'Hung Yen United', shortCode: 'HYU', color: '#f43f5e' },
        { name: 'Van Giang City', shortCode: 'VGC', color: '#a855f7' },
        { name: 'My Hao Strikers', shortCode: 'MHS', color: '#06b6d4' },
        { name: 'Khoai Chau FC', shortCode: 'KCF', color: '#ec4899' },
        { name: 'An Thi Rovers', shortCode: 'ATR', color: '#84cc16' },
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
      yellows?: number;
    }> = [
      { h: 2, a: 1, status: 'finished', scorers: ['Nguyen Minh Quan', 'Tran Duc Anh', 'Le Hoang Nam'], yellows: 1 },
      { h: 1, a: 1, status: 'finished', scorers: ['Pham Tuan Kiet', 'Do Quang Huy'], yellows: 2 },
      { h: 3, a: 0, status: 'finished', scorers: ['Nguyen Minh Quan', 'Nguyen Minh Quan', 'Vu Tien Dat'] },
      { h: 2, a: 2, status: 'finished', scorers: ['Bui Van Toan', 'Cao Xuan Duong', 'Le Hoang Nam', 'Hoang Anh Viet'], yellows: 1 },
      { h: 0, a: 2, status: 'finished', scorers: ['Pham Tuan Kiet', 'Do Thanh Tung'] },
      { h: 1, a: 0, status: 'finished', scorers: ['Tran Duc Anh'], yellows: 1 },
      { h: 2, a: 1, status: 'finished', scorers: ['Vu Tien Dat', 'Nguyen Hai Hoang', 'Bui Van Toan'] },
      { h: 3, a: 1, status: 'finished', scorers: ['Le Hoang Nam', 'Le Hoang Nam', 'Hoang Anh Viet', 'Cao Xuan Duong'] },
      { h: 1, a: 2, status: 'finished', scorers: ['Do Quang Huy', 'Nguyen Minh Quan', 'Tran Duc Anh'] },
      { h: 2, a: 0, status: 'finished', scorers: ['Pham Tuan Kiet', 'Do Thanh Tung'] },
      // Last 2 group matches: 1 LIVE now (ready for live goal demo!) and 1 scheduled/finished
      { h: 2, a: 1, status: 'live', scorers: ['Nguyen Minh Quan', 'Vu Tien Dat', 'Le Hoang Nam'], yellows: 1 },
    ];

    for (let i = 0; i < Math.min(scriptScores.length, matches.length); i++) {
      const m = matches[i]!;
      const sc = scriptScores[i]!;
      if (!m.homeTeamId || !m.awayTeamId) continue;

      await this.prisma.match.update({
        where: { id: m.id },
        data: {
          homeScore: sc.h,
          awayScore: sc.a,
          homeYellowCards: sc.yellows ?? 0,
          status: sc.status,
          startedAt: new Date(Date.now() - (12 - i) * 1800_000),
          finishedAt: sc.status === 'finished' ? new Date(Date.now() - (11 - i) * 1800_000) : null,
          winnerTeamId:
            sc.status === 'finished'
              ? sc.h > sc.a
                ? m.homeTeamId
                : sc.a > sc.h
                  ? m.awayTeamId
                  : null
              : null,
        },
      });

      // Attach goal events
      for (let g = 0; g < sc.h; g++) {
        await this.prisma.matchEvent.create({
          data: {
            matchId: m.id,
            teamId: m.homeTeamId,
            type: 'goal',
            playerName: sc.scorers[g] || 'Home Striker',
            minute: 12 + g * 11,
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
          },
        });
      }
      if (sc.yellows) {
        await this.prisma.matchEvent.create({
          data: {
            matchId: m.id,
            teamId: m.homeTeamId,
            type: 'yellow_card',
            playerName: 'Defender #4',
            minute: 31,
          },
        });
      }
    }

    return created;
  }
}
