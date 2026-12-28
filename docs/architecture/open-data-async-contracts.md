# Open data asynchronous contracts and failure policies

## Decision for this slice

No new asynchronous message contract is required for dataset metadata publication. Dataset mutations are short synchronous transactions; publication state is a read predicate, not a delayed job. The only asynchronous flow is the bounded GeoJSON export for large datasets, which reuses the existing outbox, NATS JetStream, worker and object-storage patterns with a tenant-scoped export contract.

## Existing import flow (unchanged)

The existing layer import flow remains unchanged: `geospatial.layer.import.requested` is written to the geospatial outbox in the same tenant transaction as the import job, the worker relay publishes it to NATS JetStream, and the import consumer processes it idempotently. A completed layer import advances the layer version and invalidates or versions the published dataset representations; the latest completed import becomes authoritative without changing the worker's existing append behaviour. Historical imports are not served as current features.

## Bounded GeoJSON export contract

| Field | Value |
|---|---|
| Event type | `geospatial.open-data-export.requested` (new event type in `@civitas/contracts`) |
| Payload | `tenantId`, `datasetId`, `exportId`, `correlationId` — identifiers only, no feature data |
| Producer | geospatial service, written to the geospatial outbox in the same tenant transaction as the export job row |
| Consumer | existing worker via the existing outbox relay; idempotent |
| States | `queued`, `running`, `completed`, `failed` |
| Storage | tenant-prefixed object-storage key; signed short-lived download URL |
| Limits | bounded feature count and byte size; synchronous downloads stay within configured limits, larger jobs go async |

## Synchronous versus asynchronous comparison

| Option | Benefits | Costs and failure modes | Decision |
|---|---|---|---|
| Synchronous GeoJSON download | Smallest deployment, immediate response, no queue to operate | Bounded by feature/byte limits; large exports exhaust memory or time out | Chosen within configured limits only |
| Durable outbox + worker export | Handles large exports, replay, idempotent retry | Requires relay configuration, leases/retries/DLQ, object storage, monitoring | Chosen for exports exceeding synchronous limits |

## Failure policies

- Validation or authorization failure: no dataset or export job write.
- Optimistic version conflict (`expectedVersion`): return 409 and leave the current row unchanged.
- Public read while geospatial or database is unavailable: return an explicit unavailable state in web (generic 503 without internal details); never fabricate an empty official catalogue.
- Export job failure: bounded retries with exponential backoff; after the maximum attempts the export becomes `failed` and an error summary is recorded; dead-letter handling applies.
- Idempotent replay: a replayed export event does not create duplicate jobs or duplicate objects; the consumer checks the existing export job state.
- Storage failure during export upload: the export job is marked `failed` with a bounded error summary; no partial object is served.
- Signed URL expiry: downloads require a fresh signed URL; expired URLs are rejected.
- Cross-tenant export request: the tenant context comes from the queue/outbox row written by the tenant transaction, never from the browser; a mismatched tenant resolves to no row and the job is skipped.
- Future metadata-publication worker requirement: use the existing outbox/JetStream patterns with idempotency, bounded retries, DLQ and tenant validation; do not add an untracked timer in the web process.
