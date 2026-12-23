import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { RedisIoAdapter } from '../src/realtime/redis-io.adapter';

const RUN_INT = process.env.RUN_INTEGRATION === 'true';

describe.skipIf(!RUN_INT)(
  'Layer 3 — PitchOps v2 Real PostgreSQL + Redis Socket.IO Multi-Service Integration',
  () => {
    let app: INestApplication;
    let redisAdapter: RedisIoAdapter;
    let baseUrl: string;
    let organizerToken = '';
    let refereeToken = '';
    let spectatorToken = '';

    async function apiReq<T>(
      path: string,
      opts: RequestInit = {},
      token?: string,
    ): Promise<{ status: number; data: T; text: string }> {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...((opts.headers as Record<string, string>) || {}),
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${baseUrl}${path}`, { ...opts, headers });
      const text = await res.text();
      let data = {} as T;
      try {
        data = JSON.parse(text) as T;
      } catch {
        // non-json response (ics/csv)
      }
      return { status: res.status, data, text };
    }

    beforeAll(async () => {
      process.env.AUTO_SEED = 'true';
      app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
      app.enableCors({ origin: '*' });

      const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6381';
      redisAdapter = new RedisIoAdapter(app, redisUrl);
      await redisAdapter.connectToRedis();
      app.useWebSocketAdapter(redisAdapter);

      await app.listen(0);
      const addr = app.getHttpServer().address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;

      const orgLogin = await apiReq<{ accessToken: string }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'organizer@pitchops.dev', password: 'pitchops123' }),
      });
      expect(orgLogin.status).toBe(201);
      organizerToken = orgLogin.data.accessToken;

      const refLogin = await apiReq<{ accessToken: string }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'referee@pitchops.dev', password: 'pitchops123' }),
      });
      refereeToken = refLogin.data.accessToken;

      const specLogin = await apiReq<{ accessToken: string }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'spectator@pitchops.dev', password: 'pitchops123' }),
      });
      spectatorToken = specLogin.data.accessToken;
    }, 30_000);

    afterAll(async () => {
      await app?.close();
      await redisAdapter?.closeRedis();
    });

    it('enforces 3-tier RBAC across unauthenticated, spectator, referee, and organizer endpoints', async () => {
      // Unauthenticated POST -> 401
      const unauth = await apiReq('/v1/tournaments', {
        method: 'POST',
        body: JSON.stringify({ name: 'Blocked Cup', teams: [{ name: 'A' }, { name: 'B' }] }),
      });
      expect(unauth.status).toBe(401);

      // Spectator cannot create tournament (403)
      const specCreate = await apiReq(
        '/v1/tournaments',
        {
          method: 'POST',
          body: JSON.stringify({ name: 'Blocked Cup', teams: [{ name: 'A' }, { name: 'B' }] }),
        },
        spectatorToken,
      );
      expect(specCreate.status).toBe(403);

      // Referee cannot read Organizer audit logs (403)
      const refAudit = await apiReq('/v1/audit-logs', {}, refereeToken);
      expect(refAudit.status).toBe(403);

      // Organizer reads audit logs (200)
      const orgAudit = await apiReq<{ logs: unknown[] }>('/v1/audit-logs', {}, organizerToken);
      expect(orgAudit.status).toBe(200);
      expect(Array.isArray(orgAudit.data.logs)).toBe(true);
    });

    it('runs full tournament lifecycle: create -> roster -> live Socket.IO Redis Pub/Sub -> undo -> reschedule 409 -> knockout penalties & 3rd place -> ICS/CSV', async () => {
      const startIso = new Date('2026-07-01T08:00:00.000Z').toISOString();
      const created = await apiReq<{ tournament: { id: string; slug: string } }>(
        '/v1/tournaments',
        {
          method: 'POST',
          body: JSON.stringify({
            name: `Integration Cup ${Date.now()}`,
            sport: 'football',
            format: 'group_knockout',
            legs: 1,
            thirdPlaceMatch: true,
            pitches: ['Pitch 1', 'Pitch 2'],
            matchDurationMin: 40,
            breakMin: 10,
            startDate: startIso,
            teams: [
              { name: 'Alpha FC', shortCode: 'ALP' },
              { name: 'Beta United', shortCode: 'BET' },
              { name: 'Gamma City', shortCode: 'GAM' },
              { name: 'Delta Rovers', shortCode: 'DEL' },
            ],
          }),
        },
        organizerToken,
      );
      expect(created.status).toBe(201);
      const tid = created.data.tournament.id;
      const slug = created.data.tournament.slug;

      // Connect real Socket.IO client through Redis Pub/Sub adapter
      const wsEvents: string[] = [];
      const socket: Socket = io(`${baseUrl}/live`, { transports: ['websocket'] });
      await new Promise<void>((resolve, reject) => {
        socket.on('connect', () => {
          socket.emit('tournament:join', { tournamentId: tid }, () => resolve());
        });
        socket.on('connect_error', reject);
      });
      socket.on('match:updated', () => wsEvents.push('match:updated'));
      socket.on('standings:updated', () => wsEvents.push('standings:updated'));
      socket.on('bracket:updated', () => wsEvents.push('bracket:updated'));
      socket.on('schedule:updated', () => wsEvents.push('schedule:updated'));

      try {
        const view1 = await apiReq<{
          teams: Array<{ id: string }>;
          matches: Array<{
            id: string;
            homeTeamId: string;
            awayTeamId: string;
            pitch: string;
            scheduledAt: string;
          }>;
        }>(`/v1/tournaments/${tid}`);
        expect(view1.status).toBe(200);
        // 4 teams split into 2 groups of 2 -> 2 group matches total
        expect(view1.data.matches).toHaveLength(2);

        // Add player to roster
        const addedPlayer = await apiReq<{ player: { id: string; name: string } }>(
          `/v1/tournaments/${tid}/teams/${view1.data.teams[0]!.id}/players`,
          {
            method: 'POST',
            body: JSON.stringify({ name: 'Integration Striker', jerseyNumber: 9, position: 'FWD' }),
          },
          organizerToken,
        );
        expect(addedPlayer.status).toBe(201);

        // Reschedule Match #2 onto Match #1's exact pitch & time -> MUST return 409 Conflict!
        const m1 = view1.data.matches[0]!;
        const m2 = view1.data.matches[1]!;
        const conflict = await apiReq(
          `/v1/matches/${m2.id}/schedule`,
          {
            method: 'PATCH',
            body: JSON.stringify({ pitch: m1.pitch, scheduledAt: m1.scheduledAt }),
          },
          organizerToken,
        );
        expect(conflict.status).toBe(409);

        // Reschedule Match #2 to a free time slot (+3 hours) -> 200 OK
        const cleanSlot = new Date(new Date(m1.scheduledAt).getTime() + 3 * 3600_000).toISOString();
        const moved = await apiReq(
          `/v1/matches/${m2.id}/schedule`,
          {
            method: 'PATCH',
            body: JSON.stringify({ pitch: m1.pitch, scheduledAt: cleanSlot }),
          },
          organizerToken,
        );
        expect(moved.status).toBe(200);

        // Spectator cannot score (403), Referee CAN score + Undo!
        const blockedScore = await apiReq(
          `/v1/matches/${m1.id}/events`,
          { method: 'POST', body: JSON.stringify({ type: 'goal', teamId: m1.homeTeamId, minute: 10 }) },
          spectatorToken,
        );
        expect(blockedScore.status).toBe(403);

        const goal1 = await apiReq<{ event: { id: string }; match: { homeScore: number } }>(
          `/v1/matches/${m1.id}/events`,
          {
            method: 'POST',
            body: JSON.stringify({
              type: 'goal',
              teamId: m1.homeTeamId,
              playerName: 'Integration Striker',
              assistPlayerName: 'Playmaker #10',
              minute: 12,
            }),
          },
          refereeToken,
        );
        expect(goal1.status).toBe(201);
        expect(goal1.data.match.homeScore).toBe(1);

        // Accidental 2nd goal -> 1-Click Undo -> score returns to 1!
        const accidental = await apiReq<{ event: { id: string }; match: { homeScore: number } }>(
          `/v1/matches/${m1.id}/events`,
          { method: 'POST', body: JSON.stringify({ type: 'goal', teamId: m1.homeTeamId, minute: 13 }) },
          refereeToken,
        );
        expect(accidental.data.match.homeScore).toBe(2);

        const undone = await apiReq<{ match: { homeScore: number } }>(
          `/v1/matches/${m1.id}/events/${accidental.data.event.id}`,
          { method: 'DELETE' },
          refereeToken,
        );
        expect(undone.status).toBe(200);
        expect(undone.data.match.homeScore).toBe(1);

        // Finish both group matches so Knockout unlocks
        await apiReq(
          `/v1/matches/${m1.id}/events`,
          { method: 'POST', body: JSON.stringify({ type: 'fulltime', minute: 40 }) },
          refereeToken,
        );
        await apiReq(
          `/v1/matches/${m2.id}/events`,
          { method: 'POST', body: JSON.stringify({ type: 'goal', teamId: m2.homeTeamId, minute: 20 }) },
          refereeToken,
        );
        await apiReq(
          `/v1/matches/${m2.id}/events`,
          { method: 'POST', body: JSON.stringify({ type: 'fulltime', minute: 40 }) },
          refereeToken,
        );

        // Generate Cross-Seeded Knockout Bracket (2 Semis + Final + 3rd Place Playoff = 4 matches)
        const ko = await apiReq<{
          knockoutMatches: Array<{
            id: string;
            label: string;
            isThirdPlace: boolean;
            homeTeamId: string | null;
            awayTeamId: string | null;
          }>;
        }>(`/v1/tournaments/${tid}/advance-knockout`, { method: 'POST' }, organizerToken);
        expect(ko.status).toBe(201);
        expect(ko.data.knockoutMatches).toHaveLength(4);

        const semis = ko.data.knockoutMatches.filter((m) => m.label.startsWith('Semifinals'));
        expect(semis).toHaveLength(2);

        // Finish SF #1 via Penalty Shootout (0-0, 4-2 pen -> homeTeam wins, awayTeam drops to 3rd place!)
        const sf1Ft = await apiReq<{ match: { winnerTeamId: string; homePenaltyScore: number } }>(
          `/v1/matches/${semis[0]!.id}/events`,
          {
            method: 'POST',
            body: JSON.stringify({
              type: 'fulltime',
              minute: 120,
              homePenaltyScore: 4,
              awayPenaltyScore: 2,
            }),
          },
          refereeToken,
        );
        expect(sf1Ft.status).toBe(201);
        expect(sf1Ft.data.match.winnerTeamId).toBe(semis[0]!.homeTeamId);
        expect(sf1Ft.data.match.homePenaltyScore).toBe(4);

        // Finish SF #2 cleanly 2-0
        await apiReq(
          `/v1/matches/${semis[1]!.id}/events`,
          { method: 'POST', body: JSON.stringify({ type: 'goal', teamId: semis[1]!.homeTeamId, minute: 15 }) },
          refereeToken,
        );
        await apiReq(
          `/v1/matches/${semis[1]!.id}/events`,
          { method: 'POST', body: JSON.stringify({ type: 'fulltime', minute: 40 }) },
          refereeToken,
        );

        // Verify Final AND 3rd Place Playoff are BOTH populated automatically!
        const viewKo = await apiReq<{
          knockoutMatches: Array<{
            id: string;
            label: string;
            isThirdPlace: boolean;
            homeTeamId: string | null;
            awayTeamId: string | null;
          }>;
        }>(`/v1/tournaments/${tid}`);
        const finalMatch = viewKo.data.knockoutMatches.find((m) => m.label === 'Final')!;
        const thirdMatch = viewKo.data.knockoutMatches.find((m) => m.isThirdPlace)!;
        expect(finalMatch.homeTeamId).toBe(semis[0]!.homeTeamId);
        expect(finalMatch.awayTeamId).toBe(semis[1]!.homeTeamId);
        expect(thirdMatch.homeTeamId).toBe(semis[0]!.awayTeamId);
        expect(thirdMatch.awayTeamId).toBe(semis[1]!.awayTeamId);

        // Verify Exports (.ics and .csv)
        const icsRes = await apiReq<string>(`/v1/tournaments/${slug}/calendar.ics`);
        expect(icsRes.status).toBe(200);
        expect(icsRes.text).toContain('BEGIN:VCALENDAR');
        expect(icsRes.text).toContain('BEGIN:VEVENT');

        const csvRes = await apiReq<string>(`/v1/tournaments/${slug}/standings.csv`);
        expect(csvRes.status).toBe(200);
        expect(csvRes.text).toContain('Group,Rank,Team');

        // Verify Socket.IO Redis Pub/Sub events arrived cleanly
        await new Promise((r) => setTimeout(r, 250));
        expect(wsEvents).toContain('schedule:updated');
        expect(wsEvents).toContain('match:updated');
        expect(wsEvents).toContain('standings:updated');
        expect(wsEvents).toContain('bracket:updated');
      } finally {
        socket.disconnect();
      }
    }, 30_000);
  },
);
