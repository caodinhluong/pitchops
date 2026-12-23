import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';

const RUN_INT = process.env.RUN_INTEGRATION === 'true';

describe.skipIf(!RUN_INT)(
  'Layer 4 — PitchOps v2 High-Concurrency Race & Stress Tests (Real PostgreSQL 16)',
  () => {
    let app: INestApplication;
    let baseUrl: string;
    let organizerToken = '';
    let refereeToken = '';

    async function apiReq<T>(
      path: string,
      opts: RequestInit = {},
      token?: string,
    ): Promise<{ status: number; data: T }> {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...((opts.headers as Record<string, string>) || {}),
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${baseUrl}${path}`, { ...opts, headers });
      const data = (await res.json().catch(() => ({}))) as T;
      return { status: res.status, data };
    }

    beforeAll(async () => {
      process.env.AUTO_SEED = 'true';
      app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
      await app.listen(0);
      const addr = app.getHttpServer().address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;

      const org = await apiReq<{ accessToken: string }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'organizer@pitchops.dev', password: 'pitchops123' }),
      });
      organizerToken = org.data.accessToken;

      const ref = await apiReq<{ accessToken: string }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'referee@pitchops.dev', password: 'pitchops123' }),
      });
      refereeToken = ref.data.accessToken;
    }, 30_000);

    afterAll(async () => {
      await app?.close();
    });

    it('20 parallel goal & card bursts on the exact same match yield exact 20/20 tally under FOR UPDATE lock', async () => {
      const created = await apiReq<{ tournament: { id: string } }>(
        '/v1/tournaments',
        {
          method: 'POST',
          body: JSON.stringify({
            name: `Stress Score Cup ${Date.now()}`,
            format: 'round_robin',
            teams: [{ name: 'Home Stress FC' }, { name: 'Away Stress FC' }],
          }),
        },
        organizerToken,
      );
      expect(created.status).toBe(201);

      const view = await apiReq<{
        matches: Array<{ id: string; homeTeamId: string; awayTeamId: string }>;
      }>(`/v1/tournaments/${created.data.tournament.id}`);
      const m = view.data.matches[0]!;

      // Fire 12 Home Goals + 8 Away Goals simultaneously = 20 parallel transactions!
      const requests = [
        ...Array.from({ length: 12 }, (_, i) =>
          apiReq(
            `/v1/matches/${m.id}/events`,
            {
              method: 'POST',
              body: JSON.stringify({
                type: 'goal',
                teamId: m.homeTeamId,
                playerName: `Home Scorer ${i + 1}`,
                minute: i + 1,
              }),
            },
            refereeToken,
          ),
        ),
        ...Array.from({ length: 8 }, (_, i) =>
          apiReq(
            `/v1/matches/${m.id}/events`,
            {
              method: 'POST',
              body: JSON.stringify({
                type: 'goal',
                teamId: m.awayTeamId,
                playerName: `Away Scorer ${i + 1}`,
                minute: 20 + i,
              }),
            },
            refereeToken,
          ),
        ),
      ];

      const results = await Promise.all(requests);
      expect(results.every((r) => r.status === 201)).toBe(true);

      const after = await apiReq<{
        matches: Array<{ homeScore: number; awayScore: number; events: unknown[] }>;
      }>(`/v1/tournaments/${created.data.tournament.id}`);
      expect(after.data.matches[0]!.homeScore).toBe(12);
      expect(after.data.matches[0]!.awayScore).toBe(8);
      expect(after.data.matches[0]!.events).toHaveLength(20);
    }, 30_000);

    it('10 concurrent reschedules onto the exact same (pitch, timeSlot) let exactly 1 succeed (200) and reject 9 (409)', async () => {
      // 6 teams round-robin = 15 distinct matches
      const created = await apiReq<{ tournament: { id: string } }>(
        '/v1/tournaments',
        {
          method: 'POST',
          body: JSON.stringify({
            name: `Stress Pitch Cup ${Date.now()}`,
            format: 'round_robin',
            pitches: ['Arena 1', 'Arena 2'],
            teams: Array.from({ length: 6 }, (_, i) => ({ name: `Club ${i + 1}` })),
          }),
        },
        organizerToken,
      );
      expect(created.status).toBe(201);

      const view = await apiReq<{ matches: Array<{ id: string }> }>(
        `/v1/tournaments/${created.data.tournament.id}`,
      );
      const tenMatches = view.data.matches.slice(0, 10);
      expect(tenMatches).toHaveLength(10);

      // Far-future unbooked slot -> race all 10 matches onto it simultaneously!
      const hotSlot = new Date('2027-01-15T15:00:00.000Z').toISOString();
      const responses = await Promise.all(
        tenMatches.map((m) =>
          apiReq(
            `/v1/matches/${m.id}/schedule`,
            {
              method: 'PATCH',
              body: JSON.stringify({ pitch: 'Arena VIP', scheduledAt: hotSlot }),
            },
            organizerToken,
          ),
        ),
      );

      const okCount = responses.filter((r) => r.status === 200).length;
      const conflictCount = responses.filter((r) => r.status === 409).length;
      expect(okCount).toBe(1);
      expect(conflictCount).toBe(9);
    }, 30_000);
  },
);
