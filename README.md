# PitchOps

**Sports Tournament Scheduler & Realtime Match Center — NestJS + Socket.IO Redis Pub/Sub + FIFA Head-to-Head Engine + Next.js Interactive SVG Bracket & Dynamic OG Poster.**

PitchOps automates grassroots & community sports tournaments (football, pickleball, badminton): it generates balanced Round-Robin / Group+Knockout schedules with conflict-free multi-pitch time slots, computes FIFA/UEFA multi-criteria tie-breaker standings, broadcasts live scores and bracket advancements over horizontally scalable Socket.IO + Redis Pub/Sub rooms, and renders downloadable 1200×630 matchday PNG posters on the fly.

---

## Key Engineering Highlights

- **Berger Circle Method + Multi-Pitch Constraint Solver:** Schedules even & odd team counts (`BYE` rotation + alternating home/away), snake-drafts balanced groups, and assigns `(pitch, scheduledAt)` timestamps enforcing **zero pitch overlap**, **zero simultaneous team conflict**, and **minimum rest slots** between consecutive games.
- **FIFA/UEFA Multi-Criteria Standings Engine:** Breaks points ties cleanly using a **Head-to-Head mini-league** (handling 2-way and 3-way circular ties: H2H points → H2H GD → H2H GF), followed by overall Goal Difference, Goals Scored, and **Fair-Play disciplinary points** (`yellow = -1`, `red = -3`).
- **Transactional Knockout Tree Propagation:** Wires `nextMatchId` and `nextSlot` (`home | away`) across standard power-of-2 brackets (with automatic Round 1 BYE advancement for non-power-of-2 counts like 6 or 12 teams). Ending a match at full-time atomically advances the winner into the next round slot.
- **Horizontally Scalable Realtime Broadcasts:** NestJS WebSocket Gateway backed by `@socket.io/redis-adapter` (dual `ioredis` pub/sub channels) broadcasts `match:updated`, `standings:updated`, and `bracket:updated` to room `tournament:{id}` across multiple API instances.
- **Custom Interactive SVG Bracket + Satori PNG Poster:** Renders smooth cubic Bézier SVG knockout trees with live scores and dynamically generates shareable `1200×630` PNG standings posters at `GET /api/poster/[slug]` via Next.js `ImageResponse`.

---

## Architecture

```mermaid
flowchart LR
    Web["Next.js 15 Match Center<br/>(SVG Bracket + Socket.IO Client)"] -->|"REST API"| API["NestJS 11 API + Gateway<br/>(Prisma + Swagger)"]
    Web -->|"WS /live room:tournament:{id}"| API
    API -->|"Transactional Match Events<br/>+ Bracket Auto-Propagation"| PG[("PostgreSQL 16")]
    API <-->|"Socket.IO Pub/Sub Fan-Out"| Redis[("Redis 7")]
    Web -->|"GET /api/poster/[slug]<br/>(Satori 1200x630 PNG)"| Poster["Dynamic OG Poster Route"]
    Poster --> API
```

Design decisions and algorithm notes live in [docs/architecture.md](docs/architecture.md).

---

## Quickstart (1 Command)

```bash
cp .env.example .env
docker compose up --build
```

- **Live Match Center & SVG Bracket:** http://localhost:3001
- **Dynamic Shareable Poster PNG:** http://localhost:3001/api/poster/hung-yen-community-cup-2026
- **NestJS API & Swagger Docs:** http://localhost:4001/docs
- **Health Check:** http://localhost:4001/health

Demo tournament **`Hung Yen Community Cup 2026`** (8 teams, 2 groups, 2 pitches, live match in progress, top scorers, and fair-play cards) auto-seeds on startup.

---

## Testing & Verification

```bash
# Algorithm unit tests (Berger round-robin, pitch conflict solver, knockout BYEs, FIFA H2H + Fair-Play)
cd apps/api && npm install && npm test

# Build & typecheck API + Next.js Web
cd apps/api && npm run build
cd apps/web && npm install && npm run typecheck && npm run build
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend & Realtime | NestJS 11, TypeScript, Socket.IO, `@socket.io/redis-adapter`, Swagger/OpenAPI |
| Database & Cache | PostgreSQL 16 (Prisma 6), Redis 7 (Pub/Sub fan-out) |
| Frontend & Graphics | Next.js 15 (App Router), React 19, Tailwind CSS v4, Custom SVG Bracket, `next/og` (Satori) |
| Testing & CI | Vitest, `socket.io-client`, Docker Compose, GitHub Actions |
