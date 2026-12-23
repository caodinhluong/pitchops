import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export type UserRole = 'spectator' | 'referee' | 'organizer';

export const ROLE_LEVEL: Record<UserRole, number> = {
  spectator: 1,
  referee: 2,
  organizer: 3,
};

export function hasRole(userRole: string | undefined, required: UserRole): boolean {
  if (!userRole) return false;
  const level = ROLE_LEVEL[userRole as UserRole] ?? 0;
  return level >= ROLE_LEVEL[required];
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export interface JwtClaims {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  kind: 'access' | 'refresh';
  iat: number;
  exp: number;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64url(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export function getJwtSecret(): string {
  return process.env.JWT_SECRET || 'pitchops-dev-jwt-secret-change-me';
}

export function signJwt(
  payload: Omit<JwtClaims, 'iat' | 'exp'>,
  expiresInSec: number,
  secret = getJwtSecret(),
): string {
  const now = Math.floor(Date.now() / 1000);
  const claims: JwtClaims = {
    ...payload,
    iat: now,
    exp: now + expiresInSec,
  };
  const headerB64 = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64url(JSON.stringify(claims));
  const data = `${headerB64}.${payloadB64}`;
  const sig = base64url(createHmac('sha256', secret).update(data).digest());
  return `${data}.${sig}`;
}

export function verifyJwt(token: string, secret = getJwtSecret()): JwtClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const data = `${headerB64}.${payloadB64}`;
  const expectedSig = createHmac('sha256', secret).update(data).digest();
  const actualSig = fromBase64url(sigB64);
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const claims = JSON.parse(fromBase64url(payloadB64).toString('utf8')) as JwtClaims;
    if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}
