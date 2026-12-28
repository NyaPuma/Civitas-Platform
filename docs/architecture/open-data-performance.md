# Open data performance budgets and load-test plan

## Initial budgets (hypotheses, not measured results)

| Resource | Budget |
|---|---|
| Public catalogue list | Default page size 50, maximum page size 100; cursor/limit required before raising |
| OGC collection items | Bounded `limit`/`offset` pagination; maximum page size 100; bounded bbox result sets |
| Public read P95 | < 200 ms on the local single-tenant fixture; establish a baseline before capacity claims |
| Staff mutation P95 | < 300 ms including optimistic version check |
| Database connections | Existing geospatial pool; no additional pool in this slice |
| GeoJSON export (sync) | Within configured feature and byte limits; larger jobs use the async worker |
| Payload | Dataset metadata bounded; feature properties limited to the validated allowlist |
| Rate limiting | Per-tenant and per-client public API quotas using existing Redis primitives; `Retry-After` on 429 |

## Indexes and query shape

- `(tenant_id, status, updated_at DESC, id)` for public published lists.
- `(tenant_id, slug)` unique for the immutable public slug per tenant.
- `(tenant_id, dataset_id)` on the dataset-to-layer relation and export jobs.
- Existing `layers` tenant composite relations and the `layer_features` GiST geometry index are reused for spatial queries.
- Public queries always include tenant and `status = 'published'` predicates; feature queries additionally restrict to the latest completed import and the property allowlist.
- Bounded `bbox` queries use validated ranges with explicit antimeridian and invalid-range handling; statement timeouts bound the worst case.

## Load-test plan

1. Seed two isolated tenants with overlapping dataset slugs and a mixture of draft, published and withdrawn datasets with different publication states.
2. Run concurrent public catalogue list/detail reads, OGC items and bbox queries, and staff mutations at a small municipal baseline; record P95/P99, database connections, pool wait and error rate.
3. Repeat with a larger dataset and many features; verify bounded pagination, allowlist enforcement and that withdrawn datasets do not appear.
4. Attempt cross-tenant detail/mutation, OGC collection and cache access; all negative cases must fail closed.
5. Measure cache invalidation after publish/update/withdraw and after a layer import; verify the latest completed import becomes authoritative.
6. Measure Redis and PostgreSQL degradation; verify explicit degraded UI rather than empty data, bounded 503 responses and rate-limit behaviour.
7. Measure a large GeoJSON export through the async worker path; verify idempotent replay, tenant-prefixed object keys, signed URL expiry and dead-letter handling.

No load-test result is claimed until these steps are executed and recorded. Measured results are recorded separately from budgets.
