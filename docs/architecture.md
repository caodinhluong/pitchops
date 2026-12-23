# PitchOps Architecture & Engineering Decisions (ADRs)

---

## ADR-01: Berger Circle Round-Robin (1 & 2 Legs) + Constraint Pitch Solver

**Context:** Naive nested-loop fixture generation forces back-to-back games for the same team and ignores multi-pitch parallelism or home/away fairness across double-leg seasons.

**Decision:**
- Generate pairings via the **Berger Circle Method** (fixing slot `0`, rotating indices `1..n-1`, adding a `BYE` sentinel for odd team counts, and inverting Home/Away fixtures cleanly across rounds `R+1..2R` when `legs = 2`).
- Feed generated fixtures into `assignPitchTimeSlots`, enforcing zero pitch double-booking, zero simultaneous team conflicts, strict knockout round ordering (`round N` strictly after `round N-1`), and `minRestSlots` gaps whenever physically feasible.

---

## ADR-02: Recursive FIFA/UEFA Mini-League Tie-Breakers & Disciplinary Suspensions

**Context:** Simple `ORDER BY points DESC, goal_difference DESC` produces legally incorrect rankings in official football competitions when 2 or 3 teams tie on points (including 3-way circular ties where A beats B, B beats C, and C beats A).

**Decision:**
- Group teams by equal total points first, compute an isolated H2H mini-league among only the tied teams (`H2H pts → H2H GD → H2H GF`), and **recursively resolve** any remaining sub-ties before falling through to overall GD, overall GF, **Fair-Play disciplinary points** (`-(yellow * 1 + red * 3)`), and seed.
- Compute tournament-wide `computeSuspensions()` flagging players with any direct Red Card, 2 Yellow Cards in the same match, or accumulated yellow cards `>= yellowCardSuspensionLimit`.

---

## ADR-03: Event-Sourced Match Ledger + `FOR UPDATE` Lock + 1-Click Undo

**Context:** Two referees tapping "Goal" simultaneously on tablets can trigger classic lost-update races on `matches.home_score`, and accidental clicks during live matches require reliable Undo — including reversing a 2nd-yellow auto-red or an accidental Full-Time whistle that already populated the next Knockout round.

**Decision:**
- Acquire `SELECT id FROM matches WHERE id = $1 FOR UPDATE` inside every `recordMatchEvent` and `undoMatchEvent` Prisma transaction.
- Recompute the match's entire live state deterministically from the chronological `MatchEvent[]` ledger via pure `recomputeMatchStateFromEvents()` (handling Kickoff → Half-Time → 2nd Half → Penalties → Full-Time, 2nd-yellow auto-red detection, and Penalty Shootout winners).
- On Undo of a `fulltime` event, inspect `nextMatchId` and `loserNextMatchId`; if the downstream match is still `scheduled`, cleanly clear the propagated team slot back to `null`.
- Verified under Layer 4 Stress Testing: 20 simultaneous goal bursts on the same match produce an exact `20/20` tally (`12 - 8`) with zero lost updates.

---

## ADR-04: Advisory-Lock Guarded Pitch Rescheduling (`409 Conflict`)

**Context:** Allowing organizers to move fixtures between pitches/times introduces a check-then-act race where two simultaneous reschedules can double-book the exact same pitch slot.

**Decision:**
- Acquire `SELECT pg_advisory_xact_lock(hashtext(tournamentId))` inside the `rescheduleMatch` transaction before validating `[scheduledAt, scheduledAt + matchDurationMin + breakMin)` via `detectScheduleConflicts()`.
- Reject any pitch overlap or team overlap with `HTTP 409 Conflict` and structured conflict details.
- Verified under Layer 4 Stress Testing: 10 concurrent reschedules targeting the same `(pitch, timeSlot)` yield exactly `1` HTTP `200` and `9` HTTP `409 Conflict`.

---

## ADR-05: Knockout Propagation with Penalty Shootouts & 3rd-Place Playoff

**Context:** Knockout matches cannot end in a draw, and community cups commonly feature a 3rd-Place Playoff between the two Semifinal losers.

**Decision:**
- Wire both `nextMatchId`/`nextSlot` (winners) and `loserNextMatchId`/`loserNextSlot` (Semifinal losers → `3rd Place Playoff` node) at bracket creation time.
- Support both kick-by-kick `penalty_scored` / `penalty_missed` events and direct shootout totals (`homePenaltyScore` / `awayPenaltyScore`) encoded deterministically into the `fulltime` ledger entry.

---

## ADR-06: Horizontal WebSocket Scaling with Socket.IO Redis Adapter & Graceful Shutdown

**Context:** In-memory WebSocket servers drop broadcasts across replicas once scaled beyond one container, and closing Redis before Socket.IO causes unhandled `unsubscribe` rejections during shutdown.

**Decision:**
- Mount `@socket.io/redis-adapter` backed by dedicated `pubClient`/`subClient` `ioredis` connections on `/live`, using `server.in(room).fetchSockets()` to broadcast cluster-accurate `presence:updated` spectator counts.
- Always invoke `await app.close()` **before** `await redisAdapter.closeRedis()` during shutdown so Socket.IO cleanly unsubscribes Redis channels first.

---

## ADR-07: Zero-Dependency Cryptography for 3-Tier RBAC

**Context:** Public fans must view live scores, brackets, and posters frictionlessly while mutating endpoints must be protected by role.

**Decision:**
- Hash passwords with Node's native `crypto.scryptSync` + 16-byte random salt and verify via `crypto.timingSafeEqual`.
- Sign and verify HS256 JWT access/refresh tokens with `crypto.createHmac('sha256')`, enforcing `spectator < referee < organizer` via NestJS `JwtAuthGuard` + `RolesGuard` with explicit `@Inject(...)` metadata for universal compatibility across `tsc`, `tsx`, and Vitest/esbuild.

---

## ADR-08: 3-Template Server-Rendered Satori PNG Posters & RFC-5545 Exports

**Context:** Grassroots tournament organizers share match results and knockout brackets directly on Facebook/Zalo and distribute calendars to players.

**Decision:**
- Serve 3 distinct 1200×630 PNG templates (`matchday`, `bracket`, `match`) at `GET /api/poster/[slug]` via Next.js `ImageResponse` (Satori), plus RFC-5545 `.ics` calendar feeds and RFC-4180 `.csv` standings directly from NestJS.
