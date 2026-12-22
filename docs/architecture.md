# PitchOps Architecture & Engineering Decisions (ADRs)

---

## ADR-01: Berger Circle Round-Robin + Greedy Rest-Constraint Pitch Solver

**Context:** Naive nested-loop fixture generation (`for i .. for j`) forces the same team to play back-to-back rounds and fails to balance home/away fairness or multi-pitch parallelism.

**Decision:**
- Generate round-robin pairings via the **Berger Circle Method** (fixing slot `0`, rotating indices `1..n-1`, adding a sentinel `BYE` for odd team counts, and flipping home/away on slot `0` every even round).
- Feed generated fixtures into `assignPitchTimeSlots`, which assigns `(slot, pitch)` pairs while enforcing: (1) no pitch double-booking, (2) no team playing two simultaneous games, and (3) `slot - lastSlot[team] > minRestSlots` (falling back gracefully only if the tournament physically cannot satisfy the rest gap).

---

## ADR-02: FIFA/UEFA Mini-League Head-to-Head & Fair-Play Tie-Breakers

**Context:** Simple `ORDER BY points DESC, goal_difference DESC` produces legally incorrect rankings in official football tournaments whenever two or three teams tie on points.

**Decision:**
- Group teams by equal total points first, then compute an isolated **mini-league table** containing only finished matches *between the tied teams* (H2H points → H2H GD → H2H GF).
- If still tied, fall back to overall Goal Difference, overall Goals Scored, and **Fair-Play disciplinary points** (`-(yellowCards * 1 + redCards * 3)`). Attach `tieBreakerNote` (`H2H pts`, `Fair-Play`, etc.) so spectators understand *why* rank order was decided.

---

## ADR-03: Event-Ledger Match State & Atomic Knockout Bracket Propagation

**Context:** Overwriting raw scores with `PATCH /matches/:id` loses goal timestamps, scorer leaderboards, and card history, and risks race conditions when advancing winners into knockout rounds.

**Decision:**
- Persist every state mutation as an immutable `match_events` record (`kickoff`, `goal`, `own_goal`, `yellow_card`, `red_card`, `fulltime`) inside a single Prisma `$transaction` that updates `matches` and immediately writes `winnerTeamId` into `nextMatchId` (`homeTeamId` or `awayTeamId` per `nextSlot`).

---

## ADR-04: Horizontal WebSocket Scaling with Socket.IO Redis Adapter

**Context:** In-memory WebSocket servers drop broadcasts across replicas once scaled beyond one container.

**Decision:**
- Mount `@socket.io/redis-adapter` backed by dedicated `pubClient`/`subClient` `ioredis` connections on the `/live` namespace. Room broadcasts (`tournament:{id}`) fan out identically across replicas while falling back cleanly to in-memory mode if Redis is absent in local unit tests.
