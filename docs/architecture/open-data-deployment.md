# Open data deployment topology and operational runbook

## Topology

Use the existing small Compose topology: PostgreSQL (with PostGIS), Redis, NATS JetStream and object storage, plus the existing geospatial, worker and web processes. Open data adds no new deployable service, database, broker consumer, realtime gateway or separate cache.

```text
browser -> web/BFF -> geospatial HTTP -> geospatial PostgreSQL (RLS, PostGIS)
                                      -> Redis (public cache, rate-limit quotas)
public browser -> web/BFF -> host-resolved public geospatial projection
                                                    -> OGC / DCAT / catalogue routes
staff browser -> web/BFF -> authenticated geospatial staff routes
geospatial -> outbox -> NATS JetStream -> worker -> object storage (tenant-prefixed export)
```

## Runbook

1. Review and apply `apps/geospatial/migrations/008_open_data_catalogue.sql` with the normal geospatial migrator (forward-only; do not alter existing migrations).
2. Restart geospatial, worker and web; check `/health` on each and run the focused open-data integration suite.
3. Verify a draft dataset is invisible publicly, a published dataset is visible only on its own tenant host, and a withdrawn dataset disappears from every authoritative public query.
4. Verify the property allowlist: non-allowlisted properties never appear in OGC items, GeoJSON downloads or DCAT output.
5. Verify the edge proxy sanitizes or overwrites forwarded host headers; test untrusted forwarded-host input and trusted-proxy behaviour.
6. Run browser journey, accessibility and cross-tenant checks before release.

## Rollback and failure recovery

Roll back web/geospatial/worker application code first. The additive tables can remain unused; do not drop data during an application rollback. If a dataset mutation fails mid-transaction, the transaction rolls back so the dataset and its source relation cannot diverge. If the public catalogue is unavailable, show an explicit unavailable state and retry; never substitute fabricated datasets or a successful empty feed. If an export fails after bounded retries, the export job is marked `failed` with a bounded error summary and dead-letter handling applies; no partial object is served.

## Operational monitoring

Track dataset mutation error rate, public upstream latency, cache invalidation rate, rate-limit rejection rate, export queue lag, export failure rate and object-storage errors. There is no open-data realtime or socket metric in this slice. Any future scheduled side effect requires a separately reviewed worker runbook.

## Configuration

- Public cache TTL and quota defaults are documented in `open-data-performance.md` and tuned through the existing geospatial configuration.
- Export feature/byte limits are configured through the existing worker and geospatial configuration; synchronous downloads stay within these limits.
- Migration, rollback, cache invalidation, rate-limit tuning, proxy host handling and withdrawal behaviour are covered by this runbook and `open-data-data-cache.md`.
