# Territorial analysis performance budget

## Limits

| Resource | Limit |
|---|---|
| Global territorial jobs per worker replica | `TERRITORIAL_GLOBAL_CONCURRENCY` (default 4) |
| Concurrent jobs per tenant | `TERRITORIAL_PER_TENANT_CONCURRENCY` (default 1) |
| Layer intersections per snapshot | 200 (truncation recorded) |
| Risk intersections per snapshot | 100 (truncation recorded) |
| Database statement timeout | 15 s (pool default) |
| Processing lease | 45 s, renewed every 15 s |

## Measured

- Small fixture (2 layer features, 2 risks): 325-639 ms analysis, 607-729 ms
  fresh queue wait (single worker, 2026-12-18).
- 100k-feature layer viewport P95: see the earlier viewport measurements in the
  workspace architecture notes (235.9 ms).

## Known limitation: RLS and GiST pre-filtering

With forced row-level security, the tenant policy predicate is not leakproof,
so PostgreSQL does not use the `geometry` GiST index to pre-filter
`geometry && polygon` inside the tenant scan; it scans the tenant's features
first. Joint planning keeps correctness but costs grow with the tenant's
feature count. A cold-cache analysis over roughly 300k features exceeded the
10 s statement timeout once before warming.

Options were evaluated without weakening RLS:

- composite GiST `(tenant_id, geometry)` (requires `btree_gist`): measured and
  not chosen by the planner for the real query;
- explicit tenant predicate plus bbox CTE: already present, same plan;
- security-definer helpers or `row_security = off`: rejected because they
  bypass or weaken tenant isolation;
- partitioning: not justified by the current workload.

The statement timeout bounds the worst case, failures retry with backoff, and
the runbook covers recovery. A purpose-built large-layer benchmark is required
before any production capacity commitment.
