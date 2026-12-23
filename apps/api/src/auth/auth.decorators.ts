import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { JwtClaims, UserRole } from './auth.utils';

export const ROLES_KEY = 'pitchops_min_role';
export const RequireRole = (role: UserRole) => SetMetadata(ROLES_KEY, role);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtClaims | undefined => {
    const req = ctx.switchToHttp().getRequest<{ user?: JwtClaims }>();
    return req.user;
  },
);
