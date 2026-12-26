# Editorial deployment topology and operational runbook

## Topology

Use the existing small Compose topology: PostgreSQL, Redis, NATS and object storage as required by the rest of the platform, plus the existing content and web processes. Editorial does not add a worker, broker consumer, realtime gateway or separate database.

```text
browser -> web/BFF -> content HTTP -> content PostgreSQL (RLS)
                                -> append-only revision row (same transaction)
public browser -> web/BFF -> host-resolved public content projection
```

## Runbook

1. Review and apply `apps/content/migrations/003_editorial.sql` with the normal content migrator.
2. Restart content and web; check `/health` on both and run the focused editorial integration suite.
3. Verify a draft is invisible publicly, an approved future article is scheduled, and an approved due article is visible only on its own tenant host.
4. Check revision rows and confirm direct UPDATE/DELETE attempts are rejected.
5. Run browser journey, accessibility and cross-tenant checks before release.

## Rollback and failure recovery

Roll back web/content application code first. The additive tables can remain unused; do not drop data during an application rollback. If a mutation fails after the article update but before its revision insert, the transaction must roll back both. If public content is unavailable, show an explicit unavailable state and retry; never substitute fabricated articles or a successful empty feed.

## Operational monitoring

Track content mutation error rate, public upstream latency and revision insert failures. There is no editorial queue lag or socket metric in this slice. Any future scheduled side effect requires a separately reviewed worker runbook.
