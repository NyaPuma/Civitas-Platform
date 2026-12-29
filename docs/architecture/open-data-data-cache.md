# Open data data and cache strategy

## Persistence

PostgreSQL database `civitas_geospatial` owns datasets, dataset-to-layer relations and export jobs. The geospatial service uses the existing restricted application role and forced RLS. New tables use tenant-leading indexes and composite tenant relations. Object storage holds only async GeoJSON export files under tenant-prefixed keys; no new cache service is required — Redis is reused for public response caching and rate-limit quotas.

## Cache entries

| Entry | Owner/key | TTL and invalidation | Sensitivity |
|---|---|---|---|
| Public catalogue list | Host-resolved geospatial response; Redis key includes tenant ID, dataset identity, publication version, layer version and normalized query parameters | `public, max-age=30`; dataset mutation invalidates or versions the relevant tenant cache entries after commit | Public published datasets only |
| Public dataset detail | Same tenant-qualified key pattern | Same bounded TTL; withdrawal excludes the dataset from every authoritative query immediately | Public published dataset only |
| OGC collections/items/features | Same tenant-qualified key pattern with collection slug and query parameters | Same bounded TTL; a completed layer import advances the layer version and invalidates or versions the published representations | Public allowlisted properties only |
| DCAT JSON-LD | Same tenant-qualified key pattern | Same bounded TTL | Public sanitized metadata only |
| Staff list/detail and mutations | Authenticated API | `no-store`; version checked on every mutation | Tenant/private |
| Export job status | Authenticated API | `no-store` | Tenant/private |
| Export file | Object storage, tenant-prefixed key | Signed short-lived URL; no shared cache | Tenant/private until published projection is applied |

There is no global cache key and no client-provided tenant key. Every Redis key and invalidation operation includes the resolved tenant ID. Cache failure must not change authorization or turn an upstream failure into an empty official catalogue. Public caching is limited to host-resolved, already-public projections; authenticated and export data never enter a shared/CDN cache. HTTP responses support ETag and Last-Modified for stable public representations, conditional 304 responses, and host-aware `Vary` so an intermediary never serves one tenant's data to another.

## Staleness and withdrawal

Withdrawing a dataset is an explicit transition to `withdrawn`; the dataset is excluded from every authoritative public query immediately after commit. Only the documented bounded HTTP/Redis cache TTL can delay removal from an intermediary. A completed layer import advances the layer version, making the latest completed import authoritative without serving historical imports as current features.

## Retention

Datasets remain in `draft`, `published` or `withdrawn` state; withdrawal removes public visibility but does not delete the staff record. Deletion, if required later, needs an explicit retention and legal review rather than an undocumented hard delete. Export files are removed or expire according to the object-storage lifecycle; signed URLs are short-lived.
