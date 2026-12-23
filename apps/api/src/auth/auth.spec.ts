import { describe, expect, it } from 'vitest';
import { hashPassword, hasRole, signJwt, verifyJwt, verifyPassword } from './auth.utils';

describe('PitchOps v2 Auth & RBAC Security Primitives', () => {
  it('hashes and verifies passwords with scrypt salt and rejects wrong passwords', () => {
    const h1 = hashPassword('pitchops123');
    const h2 = hashPassword('pitchops123');
    expect(h1).not.toBe(h2); // Unique random salt per hash
    expect(verifyPassword('pitchops123', h1)).toBe(true);
    expect(verifyPassword('wrongpass', h1)).toBe(false);
    expect(verifyPassword('pitchops123', 'malformed-hash')).toBe(false);
  });

  it('signs and verifies HS256 JWT tokens and rejects tampered or expired tokens', () => {
    const secret = 'test-secret-key';
    const token = signJwt(
      {
        sub: 'u-1',
        email: 'organizer@pitchops.dev',
        name: 'Cup Organizer',
        role: 'organizer',
        kind: 'access',
      },
      60,
      secret,
    );

    const claims = verifyJwt(token, secret);
    expect(claims?.email).toBe('organizer@pitchops.dev');
    expect(claims?.role).toBe('organizer');

    // Wrong secret / tampered signature
    expect(verifyJwt(token, 'other-secret')).toBeNull();
    expect(verifyJwt(`${token}x`, secret)).toBeNull();

    // Expired token
    const expired = signJwt(
      { sub: 'u-1', email: 'a@b.com', name: 'A', role: 'referee', kind: 'access' },
      -10,
      secret,
    );
    expect(verifyJwt(expired, secret)).toBeNull();
  });

  it('enforces 3-tier RBAC hierarchy (spectator < referee < organizer)', () => {
    expect(hasRole('organizer', 'organizer')).toBe(true);
    expect(hasRole('organizer', 'referee')).toBe(true);
    expect(hasRole('referee', 'referee')).toBe(true);
    expect(hasRole('referee', 'organizer')).toBe(false);
    expect(hasRole('spectator', 'referee')).toBe(false);
    expect(hasRole(undefined, 'spectator')).toBe(false);
  });
});
