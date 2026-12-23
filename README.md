# PitchOps v2.0

**Sports Tournament Operations & Realtime Match Center — NestJS 11 + Event-Sourced Match Ledger (`FOR UPDATE` + 1-Click Undo) + Socket.IO Redis Pub/Sub + FIFA Recursive H2H Engine + Next.js 15 SVG Bracket & 3-Template Satori Poster Studio.**

PitchOps automates community and semi-pro tournaments (football, pickleball, badminton): it generates single or double-leg Berger Round-Robin and Group+Knockout schedules with conflict-free multi-pitch time slots, enforces PostgreSQL advisory locks on live pitch rescheduling, computes recursive FIFA/UEFA multi-criteria standings and disciplinary suspensions, broadcasts sub-second scores & spectator presence over Socket.IO + Redis Pub/Sub, exports RFC-5545 `.ics` calendars & `.csv` standings, and renders 3 dynamic 1200×630 PNG poster templates on the fly.

---

## Key Engineering Highlights (v2.0)

- **3-Tier RBAC Authentication (`scrypt` + HS256 JWT):** Zero-dependency `scryptSync` + constant-time `timingSafeEqual` + HS256 JWT access/refresh tokens. Public fans browse live scores, SVG brackets, rosters, and posters freely without login, while **Referee** (`recordEvent`, `undoEvent`, penalty shootouts) and **Organizer** (tournament wizard, pitch rescheduling, roster CRUD, knockout seeding, audit trail) endpoints are guarded cleanly.
- **Event-Sourced Match Ledger + `FOR UPDATE` Row Lock + 1-Click Undo:** Every goal, assist, own goal, yellow/red card, penalty kick, half-time, and full-time whistle is recorded under a PostgreSQL `SELECT ... FOR UPDATE` row lock and deterministically replayed (`recomputeMatchStateFromEvents`). Undoing any event recalculates score, cards (including **2nd Yellow → Auto Red**), penalty totals, and even cleans up unplayed downstream Knockout slots!
- **Berger Round-Robin (1 or 2 Legs), 3rd-Place Playoff & Advisory-Lock Rescheduling:** Supports single and mirrored Home/Away double round-robin, standard seeded knockout trees with Round-1 BYEs and Semifinal-loser **3rd-Place Playoff**, plus conflict-checked pitch rescheduling (`PATCH /v1/matches/:id/schedule`) serialized via `pg_advisory_xact_lock` so overlapping pitch or team slots fail cleanly with `HTTP 409 Conflict`.
- **FIFA/UEFA Recursive H2H Standings, Assists & Suspension Watch:** Breaks 2-way and **3-way circular points ties** via recursive Head-to-Head mini-leagues (`H2H pts → H2H GD → H2H GF → Overall GD → Overall GF → Fair-Play → Seed`), tracks **Golden Boot + Playmaker Assists (`G+A`)**, and automatically flags players suspended from direct reds, 2nd yellows, or accumulated yellow limits.
- **Socket.IO Redis Pub/Sub Fan-Out & Live Presence:** Dual-client `@socket.io/redis-adapter` broadcasts `match:updated`, `standings:updated`, `bracket:updated`, `schedule:updated`, and live `presence:updated` (`spectatorsOnline`) across multiple API pods.
- **3-Template Satori PNG Poster Studio & Calendar Exports:** Dynamically renders 1200×630 PNGs via Next.js `ImageResponse` for **`matchday`** (Standings + Top Scorers), **`bracket`** (Knockout Tree + Champion Banner), and **`match`** (Single-Match Spotlight with Penalties & Scorers), alongside RFC-5545 `.ics` and `.csv` exports.

---

## Architecture

```mermaid
flowchart LR
    Fan["Public Fans / Multi-Tab<br/>(Live Scores · SVG Bracket · .ICS)"] -->|"REST + WS /live"| API["NestJS 11 API + Gateway<br/>(RBAC · Ledger · Scheduler · FIFA)"]
    Staff["Organizer & Referees<br/>(JWT Bearer)"] -->|"Score · Undo · Penalties · Reschedule"| API
    API -->|"FOR UPDATE & Advisory Locks<br/>(Prisma Transactions)"| PG[("PostgreSQL 16<br/>Tournaments · Players · Events · Audits")]
    API <-->|"Socket.IO Redis Adapter<br/>+ Live Room Presence"| Redis[("Redis 7<br/>Pub/Sub")]
    Web["Next.js 15 Match Center<br/>(5 Tabs · Pitch Board · Rosters)"] <-->|"REST + Socket.IO"| API
    Web -->|"GET /api/poster/[slug]?template=<br/>matchday | bracket | match"| Poster["Satori 1200×630 PNG Studio"]
```

Architectural Decision Records (ADR-01 → ADR-08) live in [docs/architecture.md](docs/architecture.md).

---

## Quickstart (1 Command)

```bash
cp .env.example .env
docker compose up --build
```

- **Live Match Center & SVG Bracket:** http://localhost:3001
- **Dynamic Shareable Posters (3 Templates):**
  - `http://localhost:3001/api/poster/hung-yen-community-cup-2026?template=matchday`
  - `http://localhost:3001/api/poster/hung-yen-community-cup-2026?template=bracket`
  - `http://localhost:3001/api/poster/hung-yen-community-cup-2026?template=match`
- **NestJS API & Swagger Docs:** http://localhost:4001/docs
- **Health Check:** http://localhost:4001/health

### Seeded Demo RBAC Accounts (1-Click Sign-In via *Staff Sign-In*)

| Role | Email | Password | Permissions |
|---|---|---|---|
| **Organizer** | `organizer@pitchops.dev` | `pitchops123` | Create cups, reschedule pitches, advance knockout, manage rosters, view audit logs |
| **Referee** | `referee@pitchops.dev` | `pitchops123` | Live scoring (goals, assists, cards, penalty shootouts), half-time/full-time, 1-click Undo |
| **Spectator** | `spectator@pitchops.dev` | `pitchops123` | Read-only fan account (public browsing also works without sign-in) |

Demo tournament **`Hung Yen Community Cup 2026`** (8 teams, 22 registered players, assists, an active suspension trigger, 2 pitches, and 1 LIVE match in progress) auto-seeds on startup.

---

## 5-Layer Testing Pyramid & Verified Results

| Layer | Scope & Stack | Command | Verified Result |
|---|---|---|---|
| **Layer 1: Unit** | Vitest + V8 Coverage (`scheduler`, `standings`, `match-ledger`, `calendar`, `auth.utils`) | `npm run test:api:cov` | **15/15 PASS** (`src/engine` **91.88%** stmts / **100%** funcs; `auth.utils` **94.87%**) |
| **Layer 2: Component** | Next.js 15 React Testing Library + happy-dom (`KnockoutBracket`, `MatchOperatorModal`, `PitchScheduleBoard`, `PosterStudio`) | `npm run test:web` | **4/4 PASS** (RBAC lock, Penalty shootout controls, Undo DELETE, 409 Conflict alert, 3 Poster templates) |
| **Layer 3: Multi-Service Integration** | NestJS + Real PostgreSQL 16 + Real Redis 7 + `socket.io-client` | `npm run test:api:int` | **2/2 PASS** (RBAC, Roster, Undo, 409 Reschedule, Knockout Penalties + 3rd Place, Redis Pub/Sub broadcasts, `.ics`/`.csv`) |
| **Layer 4: Concurrency Stress** | Real PostgreSQL 16 race verification (`FOR UPDATE` + `pg_advisory_xact_lock`) | `npm run test:api:stress` | **2/2 PASS** (20 parallel goal bursts → exact `12-8` / `20/20`; 10 concurrent reschedules → exact `1` HTTP 200 + `9` HTTP 409) |
| **Layer 5: Real 2-Tab Browser E2E** | Full stack (Postgres + Redis + NestJS + Next.js 15) + Playwright Chromium | `npm run test:e2e` | **3/3 Journeys PASS** (Public Live WS + Organizer Wizard + Pitch 409 → 2-Tab Socket.IO Live Goal & 1-Click Undo → Knockout Penalties, Champion Crown, 3 Satori PNG magic-byte checks & `.ics`) |

---

## API Reference (v2.0)

| Method & Path | Role | Purpose |
|---|---|---|
| `GET /health` | Public | Health check (PostgreSQL, Redis Pub/Sub status, tournament/user counts) |
| `POST /v1/auth/register`, `/login`, `/refresh` | Public | Scrypt + HS256 JWT authentication |
| `GET /v1/auth/me` | Authenticated | Current staff/fan profile |
| `GET /v1/audit-logs` | Organizer | Governance audit trail |
| `GET /v1/tournaments` & `GET /v1/tournaments/:idOrSlug` | Public | List cups or load full match center (standings, rosters, suspensions, bracket, champion) |
| `POST /v1/tournaments` | Organizer | Create tournament & auto-schedule single/double legs + conflict-free pitch slots |
| `POST /v1/tournaments/:id/advance-knockout` | Organizer | Cross-seed top-2 per group (`1A vs 2B`) + optional 3rd-place playoff |
| `POST /v1/tournaments/:id/teams/:teamId/players`, `DELETE /v1/players/:playerId` | Organizer | Manage team player rosters |
| `POST /v1/matches/:id/events` | Referee+ | Record match event under `FOR UPDATE` lock & broadcast via Socket.IO Redis |
| `DELETE /v1/matches/:id/events/:eventId` | Referee+ | 1-click Undo event with full ledger recomputation & downstream bracket cleanup |
| `PATCH /v1/matches/:id/schedule` | Organizer | Reschedule match pitch/time with advisory-lock conflict detection (`409` on overlap) |
| `GET /v1/tournaments/:idOrSlug/calendar.ics` | Public | RFC-5545 iCalendar fixture export |
| `GET /v1/tournaments/:idOrSlug/standings.csv` | Public | RFC-4180 CSV standings export |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend & Realtime | NestJS 11, TypeScript, Socket.IO, `@socket.io/redis-adapter`, Swagger/OpenAPI, Zod |
| Database & Cache | PostgreSQL 16 (Prisma 6, `FOR UPDATE` + `pg_advisory_xact_lock`), Redis 7 (Pub/Sub fan-out) |
| Frontend & Graphics | Next.js 15 (App Router), React 19, Tailwind CSS v4, Custom SVG Bracket, `next/og` (Satori) |
| Testing & CI | Vitest + V8 Coverage, React Testing Library, `socket.io-client`, Playwright Chromium, GitHub Actions (5-Layer CI) |
