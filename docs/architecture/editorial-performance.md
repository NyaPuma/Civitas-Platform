# Editorial performance budgets and load-test plan

## Initial budgets (hypotheses, not measured results)

| Resource | Budget |
|---|---|
| Staff/public list | At most 100 articles per page; cursor/limit required before raising |
| Public detail | One indexed tenant/article lookup |
| Public read P95 | < 200 ms on the local single-tenant fixture; establish a baseline before capacity claims |
| Mutation P95 | < 300 ms including revision insert |
| Database connections | Existing content pool; no additional pool in this slice |
| Payload | Article body bounded to 20,000 characters; revision metadata bounded |

## Indexes and query shape

- `(tenant_id, status, publish_at DESC, id)` for due public lists.
- `(tenant_id, created_at DESC, id DESC)` for staff lists.
- Unique `(id, tenant_id)` and revision `(tenant_id, article_id, version)` constraints support tenant-safe lookups and idempotent history.
- Public queries always include tenant, status and due-time predicates; detail uses the same predicate.

## Load-test plan

1. Seed two isolated tenants with overlapping article IDs and a mixture of draft, in-review, approved-future, approved-due and archived articles.
2. Run concurrent public list/detail reads and staff mutations at a small municipal baseline; record P95/P99, database connections, pool wait and error rate.
3. Repeat with a larger article body and many scheduled articles; verify that future articles do not appear and that due articles appear without a worker.
4. Attempt cross-tenant detail/mutation and revision access; all negative cases must fail closed.
5. Measure a content-service restart and a public-cache expiry; verify explicit degraded UI rather than empty data.

No load-test result is claimed until these steps are executed and recorded.
