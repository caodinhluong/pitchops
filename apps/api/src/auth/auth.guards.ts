import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './auth.decorators';
import { hasRole, verifyJwt, type JwtClaims, type UserRole } from './auth.utils';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: JwtClaims;
    }>();
    const authHeader = req.headers.authorization || req.headers.Authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }
    const claims = verifyJwt(token);
    if (!claims || claims.kind !== 'access') {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    req.user = claims;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const minRole = this.reflector.getAllAndOverride<UserRole | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!minRole) return true;

    const req = context.switchToHttp().getRequest<{ user?: JwtClaims }>();
    if (!req.user) {
      throw new UnauthorizedException('Authentication required');
    }
    if (!hasRole(req.user.role, minRole)) {
      throw new ForbiddenException(`Requires ${minRole} role or higher`);
    }
    return true;
  }
}
