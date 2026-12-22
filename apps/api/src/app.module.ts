import { Module } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';
import { MatchGateway } from './realtime/match.gateway';
import { TournamentsController } from './tournaments/tournaments.controller';
import { TournamentsService } from './tournaments/tournaments.service';

@Module({
  controllers: [TournamentsController],
  providers: [PrismaService, MatchGateway, TournamentsService],
})
export class AppModule {}
