# Editorial data and cache strategy

## Persistence

PostgreSQL database `civitas_content` owns articles and revisions. The content service uses the existing restricted application role and forced RLS. No object storage, external CMS or new cache service is required.

## Cache entries

| Entry | Owner/key | TTL and invalidation | Sensitivity |
|---|---|---|---|
| Public article list | Host-resolved content response | `public, max-age=30`; writes may take up to 30 s to propagate | Public due articles only |
| Public article detail | Host-resolved content response | Same bounded TTL; due/archived state is rechecked on origin | Public due article only |
| Staff list/detail and mutations | Authenticated API | `no-store`; version checked on every mutation | Tenant/private |
| Revision log | Content database | No cache | Staff/audit only |

There is no global cache key and no client-provided tenant key. Cache failure must not change authorization or turn an upstream failure into an empty official feed. Public caching is limited to host-resolved, already-public projections; authenticated and revision data never enter a shared/CDN cache.

## Retention

Articles remain until archived; archiving removes public visibility but does not delete the staff record or revision history. Deletion, if required later, needs an explicit retention and legal review rather than an undocumented hard delete.
