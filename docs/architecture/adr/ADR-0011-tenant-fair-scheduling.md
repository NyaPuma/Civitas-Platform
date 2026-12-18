# ADR-0011: Tenant-fair scheduling for territorial analysis

- Status: accepted
- Date: 2026-12-18

## Context

The async territorial pipeline used one JetStream durable with
`max_ack_pending: 1`. That bounded concurrency but could not schedule fairly:
JetStream delivers in stream order, so one municipality's backlog sat in front
of another municipality's single assessment, and a crashed job needed manual
intervention.

## Decision

The PostgreSQL queue is the scheduling authority; JetStream is the durable
wake-up.

- `territorial_analysis_queue` holds one row per assessment with generation,
  enqueue time, lease token/owner/expiry, attempts, next attempt and last
  error. It is written in the same tenant transaction as the assessment and
  its outbox event.
- A worker claims fair work with `FOR UPDATE SKIP LOCKED`: candidate tenants
  are ordered by active job count, then oldest queued work. A per-tenant
  advisory lock serializes the concurrency re-check across replicas.
- Concurrency is bounded: `TERRITORIAL_GLOBAL_CONCURRENCY` per worker instance
  and `TERRITORIAL_PER_TENANT_CONCURRENCY` shared through the database.
- Leases carry a random UUID token, are renewed while the PostGIS query runs,
  and every completion, failure or retry checks generation **and** token.
- A recovery sweep requeues expired leases with backoff, or terminally fails
  them after `TERRITORIAL_MAX_ATTEMPTS`, writing the durable event in both
  cases. The scheduler tick also picks up queued rows whose wake-up message was
  lost, so the durable pipeline is reconciled continuously.
- The wake-up consumer validates the event, acks it, and nudges the scheduler.
  Losing a wake-up costs latency, never work.

## Alternatives considered

- **More JetStream consumers with per-tenant filters.** Requires dynamic
  consumer creation per tenant and still cannot coordinate a shared per-tenant
  limit across replicas.
- **Redis sorted sets for fairness.** Redis is not the system of record and the
  lease/fencing state must survive Redis loss; it would duplicate the queue.
- **In-memory fair dispatch over a prefetched window.** Bounded but local to
  one replica and starved by a large backlog filling the window.

## Consequences

- A new `civitas_scheduler` role has column-limited access to scheduling
  metadata only (never assessment content or geometry), documented in the
  tenant matrix.
- Global concurrency is per replica; the effective platform limit is
  replicas × `TERRITORIAL_GLOBAL_CONCURRENCY`, while the per-tenant limit is
  shared.
- A wake-up message being acked early is safe because the queue row is
  durable.
