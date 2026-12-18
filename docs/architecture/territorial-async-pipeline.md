# Territorial analysis: async lifecycle, data and tenancy

## Lifecycle

| Field | Values | Meaning |
|---|---|---|
| `analysis_status` | `queued`, `processing`, `completed`, `failed` | Worker processing state |
| `status` | `NULL`, `completed`, `reviewed`, `archived` | Review lifecycle; `NULL` until the analysis succeeds |

1. `POST /territorial-assessments` validates the polygon, inserts the
   assessment (`queued`), the `territorial_analysis_queue` row and the
   `geospatial.territorial-assessment.analysis.requested` outbox event in one
   tenant transaction, then returns `202`.
2. The scheduler claims a queue row (fair, per-tenant bounded), takes over the
   assessment with a lease token, runs the unchanged EPSG:3763 PostGIS
   analysis and writes the snapshot plus `analysis.completed`.
3. On a transient error the assessment returns to `queued` with a bounded
   error summary and the queue row is released with exponential backoff. After
   `TERRITORIAL_MAX_ATTEMPTS` the assessment becomes `failed`, an
   `analysis.failed` event is written and the queue row is removed.
4. `POST /territorial-assessments/:id/retry` (failed only, optimistic version)
   re-enqueues under a new generation. Stale attempts cannot write: every
   terminal update requires the current generation and lease token.
5. Review transitions are refused until `analysis_status = 'completed'`;
   `completed → reviewed → archived` is preserved.

## Data model

- `territorial_assessments`: geometry, snapshot `analysis`, metrics, review
  state, processing state, `analysis_generation`, `analysis_lease_token`,
  `analysis_lease_owner`, `analysis_lease_until`, started/completed times.
- `territorial_analysis_queue`: scheduling metadata (tenant, generation,
  correlation, enqueue time, lease, attempts, next attempt, last error).
  Forced RLS with a tenant policy for the application role and column-limited
  scheduler policies (`civitas_scheduler` can read/update lease columns only;
  it has no access to the assessment table).

## Tenant isolation

- Tenant identity in the worker comes from the queue row written by the tenant
  transaction, never from the browser or a raw event field.
- Every assessment read/write runs in `withTenantTransaction` with the
  event/queue tenant and the approved system actor.
- A mismatched tenant resolves to no row and the claim is skipped.
- The scheduler's cross-tenant visibility is limited to scheduling metadata of
  active jobs; it cannot read titles, geometry or analysis.

## Realtime event catalogue

| Event | Producer | Topic | Payload |
|---|---|---|---|
| `geospatial.territorial-assessment.analysis.requested` | geospatial / worker recovery | `territorial` | `assessmentId`, `generation` |
| `...analysis.processing` (direct hint) | worker | `territorial` | aggregate id + version |
| `...analysis.completed` | worker | `territorial` | `assessmentId`, `generation`, `analysisStatus`, `status` |
| `...analysis.failed` | worker | `territorial` | `assessmentId`, `generation`, bounded `errorSummary` |
| `...updated` | geospatial (review/notes) | `territorial` | review `status`, `analysisStatus`, `generation` |

Clients treat these as hints and refetch through the authenticated API.

## Performance

- The analysis stays bounded: 200 layer and 100 risk intersections, with
  truncation recorded in `analysis.limits` and surfaced in the UI.
- The known RLS/GiST limitation is documented in
  `docs/architecture/performance-budgets.md`; the statement timeout bounds the
  worst case and the scheduler recovers failures.
- JetStream messages carry identifiers only; geometry never leaves PostgreSQL.
