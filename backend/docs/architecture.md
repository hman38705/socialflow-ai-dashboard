# Backend Architecture

## Module Structure

All features live under `src/modules/<feature>/`. Each module is self-contained:

```
src/modules/<feature>/
├── index.ts          # re-exports the router
├── routes.ts         # Express Router (or routes.<sub>.ts for multi-router modules)
├── controller.ts     # request/response handling, no business logic
├── service.ts        # business logic
└── schema.ts         # Zod validation schemas for this module
```

Sub-directories (`services/`, `controllers/`) are acceptable when a module
grows large enough to warrant splitting files, but the flat layout above is
preferred for new modules.

### Existing modules

| Module         | Path                        | Notes                                      |
|----------------|-----------------------------|--------------------------------------------|
| auth           | `src/modules/auth/`         | controllers/ and middleware/ sub-dirs      |
| billing        | `src/modules/billing/`      | services/ sub-dir                          |
| content        | `src/modules/content/`      | routes.video / routes.tts / routes.translation |
| social         | `src/modules/social/`       | routes.youtube / routes.facebook; TikTok pending migration |
| analytics      | `src/modules/analytics/`    |                                            |
| health         | `src/modules/health/`       |                                            |
| organization   | `src/modules/organization/` |                                            |
| webhook        | `src/modules/webhook/`      |                                            |

### Route registration

`src/modules/index.ts` (`registerModules`) is the single place where module
routers are mounted onto the Express app. `src/routes/v1/index.ts` is the
**legacy** entry point and will be removed once all standalone route files are
migrated.

---

## Admin Audit Log

Admin mutations write structured audit entries. The field schema and the list
of covered admin actions are documented in
[module-architecture.md](./module-architecture.md#admin-audit-log-fields).

---

## Migration Plan

Standalone files in `src/routes/` must be migrated into modules
**one file at a time** to keep PRs reviewable. Suggested order (lowest risk
first):

| Priority | Route file              | Target module              | Notes                              |
|----------|-------------------------|----------------------------|------------------------------------|
| 1        | `routes/status.ts`      | `modules/health/`          | trivial, no service dependency     |
| 2        | `routes/config.ts`      | new `modules/config/`      |                                    |
| 3        | `routes/roles.ts`       | new `modules/roles/`       |                                    |
| 4        | `routes/audit.ts`       | new `modules/audit/`       |                                    |
| 5        | `routes/listings.ts`    | new `modules/listings/`    |                                    |
| 6        | `routes/realtime.ts`    | new `modules/realtime/`    | see Realtime / SSE and [SSE ticket service](#sse-ticket-service) |
| 7        | `routes/images.ts`      | new `modules/media/`       | group with video                   |
| 8        | `routes/exports.ts`     | new `modules/exports/`     |                                    |
| 9        | `routes/jobs.ts`        | new `modules/jobs/`        |                                    |
| 10       | `routes/circuitBreaker.ts` | new `modules/circuitBreaker/` |                               |
| 11       | `routes/ai.ts`          | new `modules/ai/`          |                                    |
| 12       | `routes/tiktok.ts`      | `modules/social/`          | add routes.tiktok.ts               |
| 13       | `routes/predictive.ts`  | new `modules/predictive/`  | currently empty                    |

**Migration steps per route file:**

1. Create `src/modules/<feature>/routes.ts` (copy router, adjust imports).
2. Register the new router in `src/modules/index.ts` (`registerModules`).
3. Remove the import and `router.use(...)` line from `src/routes/v1/index.ts`.
4. Delete the old `src/routes/<file>.ts`.
5. Verify no other file imports from the deleted path.

Once all files are migrated, delete `src/routes/` and `src/routes/v1/index.ts`.

---

## Realtime / SSE

The realtime stream issues short-lived single-use tickets before a client may
open an SSE connection. Two implementations exist:

- `backend/src/services/SSETicketService.ts` — the Redis-backed store used in
  deployments that run more than one replica. Tickets are written with a 30
  second TTL and redeemed with an atomic `GETDEL`, so a ticket can be consumed
  exactly once across the fleet.
- `backend/src/services/sseTicketService.ts` — the in-memory store, which keeps
  tickets in a per-process `Map` bounded by a size cap and reclaimed by a
  periodic TTL sweep.

See [SSE Ticket Service](#sse-ticket-service) for issuance, storage, TTL, the
sweep interval, the map size cap and the per-process limitation. The end-to-end
realtime flow (ticket issuance, stream upgrade and worker queue notifications)
is described in [worker-queue-status.md](./worker-queue-status.md).

### Ticket map cap and TTL sweep

- **Size cap** — the in-memory ticket map is bounded; it never grows without
  limit. The cap defaults to `DEFAULT_MAX_TICKETS` (10,000) and can be
  overridden via `config.sseMaxTickets`.
- **Cap reached** — new ticket issuance is rejected once the map is at its
  cap; existing tickets are not evicted to make room.
- **TTL sweep** — expired tickets are removed by a periodic sweep that runs on
  a fixed interval (`DEFAULT_SWEEP_INTERVAL_MS`, 10 seconds). The sweep
  interval is the bound on how long an expired ticket can linger in the map,
  so the effective map size is the number of tickets issued within one TTL
  window, capped as above.

See `backend/src/services/sseTicketService.ts` for the current cap, TTL and
sweep interval values, and `backend/src/services/SSETicketService.ts` for the
Redis-backed variant.

---

## Rules

- **No new files in `src/routes/`** — enforced by ESLint (see `eslint.config.js`).
- New features must start as a module under `src/modules/`.
- A module router is mounted exclusively in `registerModules`; never imported
  directly elsewhere.

---

## SSE Ticket Service

Server-Sent Events (SSE) connections are authenticated with short-lived,
single-use tickets rather than long-lived bearer tokens. The realtime route
(`routes/realtime.ts`, migrating to `modules/realtime/` — see the
[Migration Plan](#migration-plan)) issues and redeems these tickets. The
end-to-end realtime flow is described in
[worker-queue-status.md](./worker-queue-status.md); see
[module-architecture.md](./module-architecture.md) for how the service fits
with the other backend services.

Two implementations back the same interface:

| Implementation | File | Store | Use case |
|----------------|------|-------|----------|
| Redis-backed | `backend/src/services/SSETicketService.ts` | Redis, 30s TTL, atomic `GETDEL` | Multi-replica deployments |
| In-memory | `backend/src/services/sseTicketService.ts` | Per-process `Map`, TTL sweep, size cap | Single-process / local development |

### Lifecycle

```
client ──POST /realtime/ticket──▶ ticket service
                                   │ 1. generate 32 random bytes
                                   │ 2. hex-encode (64 chars)
                                   │ 3. store ticket -> userId
                                   │    Redis: 30s TTL
                                   │    in-memory: 30s TTL in the map
                                   ▼
client ◀──ticket───────────────────┘

client ──GET /realtime/stream?ticket=…──▶ ticket service
                                          │ 4. atomic lookup-and-delete
                                          │    (Redis GETDEL / map delete)
                                          │ 5. valid   -> open SSE stream
                                          │    missing -> 401
                                          ▼
```

### Issuance

- The ticket is 32 cryptographically random bytes, hex-encoded to a 64-character
  string.
- It is stored keyed by the ticket value, mapping to the authenticated user,
  with a **30 second TTL** (`DEFAULT_TTL_MS = 30_000` in the in-memory store;
  the Redis store sets a 30 second key expiry).
- Tickets are never logged or echoed back outside the issuance response.

### Redemption

- Redemption performs an atomic lookup-and-delete (`GETDEL` in Redis, a single
  map delete in memory), so a ticket can be consumed exactly once even under
  concurrent requests.
- A missing or expired ticket yields `401`; the client must request a new one.

### Bounds and sweeping (in-memory store)

- The ticket map is capped in size. The cap defaults to
  `DEFAULT_MAX_TICKETS = 10_000` and can be overridden via
  `config.sseMaxTickets`.
- When the cap is reached, issuance is rejected rather than growing unbounded;
  existing tickets are not evicted to make room.
- Expired entries are removed by a periodic sweep that runs on a fixed
  interval (`DEFAULT_SWEEP_INTERVAL_MS = 10_000`, i.e. every 10 seconds). The
  sweep timer is `unref`'d so it does not keep the process alive.
- The sweep interval is the bound on how long an expired ticket can linger in
  the map, so the effective map size is the number of tickets issued within one
  TTL window, capped as above.
- The Redis-backed store needs no sweep: Redis expires keys after the 30 second
  TTL and `GETDEL` removes redeemed tickets immediately.

### Per-process limitation

The in-memory ticket map lives in the memory of a single Node.js process. It is
**not** shared between replicas and is not backed by Redis or any other
external store.

Consequences for multi-replica deployments using the in-memory store:

- A ticket issued by one replica can only be redeemed by that same replica. If
  the SSE stream request is load-balanced to a different replica, redemption
  fails with `401` and the client must request a new ticket.
- Each replica enforces the size cap independently, so the aggregate number of
  live tickets across the fleet is the cap multiplied by the replica count.
- Each replica runs its own sweep, so expired tickets are reclaimed per process
  rather than globally.

Deployments that run more than one backend replica must therefore either pin
ticket issuance and stream requests to the same replica (for example with
sticky sessions) or use the shared Redis-backed store
(`backend/src/services/SSETicketService.ts`).
