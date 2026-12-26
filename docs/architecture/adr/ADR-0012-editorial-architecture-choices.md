# ADR-0012: Editorial architecture choices and scheduled visibility

- **Status:** Proposed
- **Date:** 2026-12-26
- **Owners:** Civitas engineering
- **Related decisions:** ADR-0002 tenant isolation; ADR-0004 messaging/realtime; ADR-0011 editorial workflow

## Context

The editorial slice needs tenant-safe persistence, public scheduled reading and minimal operational overhead. It does not need a new realtime or background delivery system.

## Architecture comparisons

| Choice | Options compared | Decision and operational cost/failure mode |
|---|---|---|
| Tenancy persistence | Shared database with forced RLS vs database-per-tenant | Keep the existing content database with tenant IDs, composite relations and forced RLS. Database-per-tenant would increase migration, backup and connection-pool cost without a measured isolation requirement. |
| Realtime transport | Socket.IO vs native WebSocket | Add neither in this slice. If live editorial invalidation is later required, compare the existing native WebSocket gateway with Socket.IO; Socket.IO adds adapter/sticky-session complexity, while native WebSocket requires more protocol implementation. |
| Event distribution | Redis Pub/Sub vs durable broker | Use neither for v1. Redis Pub/Sub is ephemeral and unsuitable as the audit log; a durable broker adds relay/consumer/DLQ operations. The revision table is the source of audit history. |
| Service communication | Synchronous vs asynchronous | Use synchronous transactions plus read-time `publishAt` evaluation. A scheduled worker would add queue leasing, retry/DLQ and monitoring without a needed side effect. |

## Decision

Reuse the content bounded context and existing tenancy model. Do not create a new microservice, database, socket topic, outbox relay or worker in this slice. Public reads evaluate approved articles whose `publishAt` is due; staff mutations and revision inserts are atomic.

## Consequences

The deployment remains small and rollback is simple. Public freshness is bounded by the documented 30-second cache TTL and database read time. A future requirement for external notification or worker-side publication must reopen this ADR and define durable delivery, retries and failure policies.

## Verification

Verify tenant isolation with the restricted DB role, due/future/archived visibility, atomic revision history, cache behavior and explicit unavailable states. Compare measured operational cost before considering a worker or realtime phase.
