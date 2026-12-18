# Worker operations: territorial analysis

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `TERRITORIAL_GLOBAL_CONCURRENCY` | 4 | Concurrent territorial jobs per worker instance |
| `TERRITORIAL_PER_TENANT_CONCURRENCY` | 1 | Shared concurrent jobs per tenant (database-enforced) |
| `TERRITORIAL_LEASE_SECONDS` | 45 | Processing lease length |
| `TERRITORIAL_LEASE_RENEW_MS` | 15000 | Lease renewal period |
| `TERRITORIAL_MAX_ATTEMPTS` | 5 | Terminal failure threshold |
| `TERRITORIAL_RETRY_BASE_MS` | 2000 | Exponential retry backoff base |
| `TERRITORIAL_TICK_MS` | 1000 | Scheduler reconciliation period |
| `TERRITORIAL_RECOVERY_INTERVAL_MS` | 30000 | Expired-lease sweep period |
| `GEOSPATIAL_SCHEDULER_DATABASE_URL` | required | `civitas_scheduler` connection for claims and recovery |

Replicas are independent and stateless except for their bounded in-memory set
of claimed jobs. Global concurrency is per replica; per-tenant concurrency is
shared through PostgreSQL. A worker registers itself by writing
`lease_owner = worker-<host>-<pid>-<suffix>` on each claim.

## Lease lifecycle

1. Claim: queue row gets a random `lease_token`, owner and expiry; the
   assessment gets the same token.
2. Renewal every 15 s extends both. Losing either (zero rows) marks the attempt
   lost: it stops renewing, and its result is discarded by the token guard.
3. Completion writes the snapshot, the terminal event and deletes the queue row
   only when generation, status and token still match.
4. Shutdown releases owned queue leases and assessment leases so another
   replica retries immediately.

## Automatic recovery

The recovery sweep finds `lease_until < now()`:

- attempts below the limit: clears the lease, backs off, resets the assessment
  to `queued` and writes a fresh `.analysis.requested` event;
- attempts at the limit: marks the assessment `failed`, writes
  `.analysis.failed` and deletes the queue row.

Concurrent sweepers are safe: the lease-token update elects one winner per row.
The scheduler tick also picks up queued rows whose wake-up message was lost, so
no assessment stays invisible because of a missing notification.

## Dead letters

- Raw message under `civitas.events.dlq.<original subject>`, with headers
  `X-Original-Subject`, `X-Delivery-Count`, `X-Failure-Reason`, `X-Tenant-Id`,
  `X-Aggregate-Id`, `X-Failed-At`. Deterministic message id makes duplicate
  publication safe.
- A consumer never acks a message whose dead-letter publication failed; it
  `nak`s for retry instead.
- Inspect with `nats stream view CIVITAS_EVENTS` or the DLQ subject in the NATS
  UI. Replay manually after fixing the cause: republish the raw payload to its
  original subject, or requeue the assessment through the retry endpoint.
  Never republish blindly.

## Manual recovery of a stuck assessment

If a row stays `processing` with an expired lease and no message remains:

```sql
UPDATE territorial_assessments
SET analysis_status = 'failed', analysis_lease_until = NULL,
    analysis_lease_token = NULL, analysis_error = 'Recovered stale lease',
    version = version + 1, updated_at = now()
WHERE id = '<id>' AND analysis_status = 'processing'
  AND analysis_lease_until < now()
RETURNING version;
```

Then `POST /territorial-assessments/<id>/retry` with that version.

## Monitoring

`GET /metrics` on the worker exposes:

- `territorial_analysis_queued_jobs`, `territorial_analysis_processing_jobs`,
  `territorial_analysis_active_tenants`,
  `territorial_analysis_oldest_queued_seconds`;
- `territorial_analysis_jobs_total{outcome}`,
  `territorial_analysis_duration_seconds`,
  `territorial_analysis_queue_wait_seconds`;
- `territorial_analysis_lease_renewals_total{outcome}`,
  `territorial_analysis_recoveries_total{outcome}`,
  `territorial_analysis_retries_total`,
  `territorial_analysis_dead_letter_failures_total`.

Suggested alerts: oldest queued age > 5 min, processing jobs stuck above the
lease window, any dead-letter failures, recovery failures, and worker
readiness (`territorial-consumer`, `territorial-scheduler`) failing.
No tenant or assessment identifiers are used as metric labels.

## Database and broker recovery

- PostgreSQL down: readiness fails; claimed jobs keep their leases until expiry
  and are recovered afterwards.
- NATS down: wake-ups stop, but the scheduler tick keeps processing the queue;
  the outbox relay retries terminal events.
- Redis down: realtime hints pause; clients reconcile through the API.
