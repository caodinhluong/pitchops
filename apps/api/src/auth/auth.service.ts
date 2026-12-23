import {
  ConflictException,
  Inject,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  hashPassword,
  signJwt,
  verifyJwt,
  verifyPassword,
  type UserRole,
} from './auth.utils';

const ACCESS_TTL_SEC = 3600; // 1h
const REFRESH_TTL_SEC = 7 * 86400; // 7d

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
  };
}

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit() {
    if (process.env.AUTO_SEED === 'true') {
      await this.seedDemoUsers();
    }
  }

  async seedDemoUsers() {
    const demoUsers: Array<{ email: string; name: string; role: UserRole; password: string }> = [
      {
        email: 'organizer@pitchops.dev',
        name: 'Cup Organizer',
        role: 'organizer',
        password: 'pitchops123',
      },
      {
        email: 'referee@pitchops.dev',
        name: 'Head Referee',
        role: 'referee',
        password: 'pitchops123',
      },
      {
        email: 'spectator@pitchops.dev',
        name: 'Matchday Fan',
        role: 'spectator',
        password: 'pitchops123',
      },
    ];

    for (const u of demoUsers) {
      await this.prisma.user.upsert({
        where: { email: u.email },
        update: {},
        create: {
          email: u.email,
          name: u.name,
          role: u.role,
          passwordHash: hashPassword(u.password),
        },
      });
    }
  }

  private issueTokens(user: { id: string; email: string; name: string; role: string }): AuthResponse {
    const role = user.role as UserRole;
    const base = { sub: user.id, email: user.email, name: user.name, role };
    return {
      accessToken: signJwt({ ...base, kind: 'access' }, ACCESS_TTL_SEC),
      refreshToken: signJwt({ ...base, kind: 'refresh' }, REFRESH_TTL_SEC),
      user: { id: user.id, email: user.email, name: user.name, role },
    };
  }

  async register(input: { email: string; name: string; password: string }): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }
    const user = await this.prisma.user.create({
      data: {
        email,
        name: input.name.trim(),
        role: 'spectator',
        passwordHash: hashPassword(input.password),
      },
    });
    return this.issueTokens(user);
  }

  async login(input: { email: string; password: string }): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issueTokens(user);
  }

  async refresh(refreshToken: string): Promise<AuthResponse> {
    const claims = verifyJwt(refreshToken);
    if (!claims || claims.kind !== 'refresh') {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    const user = await this.prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user) {
      throw new UnauthorizedException('Account not found');
    }
    return this.issueTokens(user);
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });
    if (!user) throw new UnauthorizedException('Account not found');
    return { user };
  }

  async recordAudit(
    actorEmail: string,
    action: string,
    resourceType: string,
    resourceId: string,
    metadata: Record<string, unknown> = {},
  ) {
    await this.prisma.auditLog
      .create({
        data: {
          actorEmail,
          action,
          resourceType,
          resourceId,
          metadata: metadata as Prisma.InputJsonValue,
        },
      })
      .catch(() => {});
  }

  async listAuditLogs(limit = 50) {
    const logs = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.min(200, Math.max(1, limit)),
    });
    return { logs };
  }
}
