import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, RequireRole } from './auth.decorators';
import { JwtAuthGuard, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';
import type { JwtClaims } from './auth.utils';

const RegisterSchema = z.object({
  email: z.string().email().max(120),
  name: z.string().trim().min(2).max(80),
  password: z.string().min(6).max(128),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(10),
});

@ApiTags('Auth & Audit')
@Controller()
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post('v1/auth/register')
  @ApiOperation({ summary: 'Register a new spectator account (scrypt + HS256 JWT)' })
  async register(@Body() body: unknown) {
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return this.auth.register(parsed.data);
  }

  @Post('v1/auth/login')
  @ApiOperation({ summary: 'Sign in with email & password' })
  async login(@Body() body: unknown) {
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return this.auth.login(parsed.data);
  }

  @Post('v1/auth/refresh')
  @ApiOperation({ summary: 'Exchange refresh token for a fresh access/refresh token pair' })
  async refresh(@Body() body: unknown) {
    const parsed = RefreshSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return this.auth.refresh(parsed.data.refreshToken);
  }

  @Get('v1/auth/me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get authenticated user profile' })
  async me(@CurrentUser() user: JwtClaims) {
    return this.auth.getProfile(user.sub);
  }

  @Get('v1/audit-logs')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequireRole('organizer')
  @ApiOperation({ summary: 'List governance audit trail (Organizer only)' })
  async listAuditLogs(@Query('limit') limit?: string) {
    return this.auth.listAuditLogs(limit ? Number(limit) : 50);
  }
}
