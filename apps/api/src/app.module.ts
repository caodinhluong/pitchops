import { Module } from '@nestjs/common';
import { AuthController } from './auth/auth.controller';
import { JwtAuthGuard, RolesGuard } from './auth/auth.guards';
import { AuthService } from './auth/auth.service';
import { PrismaService } from './prisma/prisma.service';
import { MatchGateway } from './realtime/match.gateway';
import { TournamentsController } from './tournaments/tournaments.controller';
import { TournamentsService } from './tournaments/tournaments.service';

@Module({
  controllers: [AuthController, TournamentsController],
  providers: [
    PrismaService,
    AuthService,
    JwtAuthGuard,
    RolesGuard,
    MatchGateway,
    TournamentsService,
  ],
})
export class AppModule {}
