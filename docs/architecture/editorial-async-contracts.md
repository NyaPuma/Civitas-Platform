# Editorial asynchronous contracts and failure policies

## Decision for this slice

No new asynchronous message contract is required. Article mutations are short synchronous transactions. Public visibility of an approved article is a time-based read predicate, not a delayed job. The append-only revision row commits in the same transaction as the article mutation.

## Synchronous versus asynchronous comparison

| Option | Benefits | Costs and failure modes | Decision |
|---|---|---|---|
| Synchronous HTTP + read-time schedule | Smallest deployment, immediate consistency for writes, no queue to operate | Database clock determines due visibility; read latency affects freshness; no external side effect | Chosen for v1 |
| Durable outbox + scheduled worker | Can perform later side effects and replay work | Requires relay configuration, leases/retries/DLQ, monitoring and more operational cost | Revisit only if a worker-side action is required |

## Failure policies

- Validation or authorization failure: no article or revision write.
- Optimistic version conflict: return 409 and leave the current row unchanged.
- Public read while content is unavailable: return an explicit unavailable state in web; never fabricate an empty official feed.
- Clock skew: store UTC timestamps and evaluate them in PostgreSQL; clients display the stored instant with their locale/timezone.
- Revision insert failure: roll back the article mutation so the audit trail and current state cannot diverge.
- Future worker requirement: use the existing outbox/JetStream patterns with idempotency, bounded retries, DLQ and tenant validation; do not add an untracked timer in the web process.

## Revision contract

Each successful mutation inserts one revision with tenant, article, new version, action, actor, timestamp, changed-field names and optional staff-only note. Updates and deletes of revision rows are rejected by the database trigger.
