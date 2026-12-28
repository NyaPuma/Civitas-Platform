# Open data tenant ownership and isolation matrix

Tenant identity is resolved on the server from the trusted hostname path already used by the geospatial service. A client-supplied tenant ID or tenant slug is never authoritative. Unknown, suspended or ambiguous tenants fail closed.

| Entity/path | Owner and class | Enforcement | Public/cache rule |
|---|---|---|---|
| `open_data_datasets` | geospatial, tenant-owned | `tenant_id NOT NULL`, composite `(id, tenant_id)` relations, forced RLS and tenant transaction context | Host-resolved public projection only when `published` |
| `open_data_dataset_layers` | geospatial, tenant-owned | Composite dataset/tenant FK and layer/tenant FK with matching tenant; forced RLS | Never public directly; only through the published dataset projection |
| `open_data_export_jobs` | geospatial, tenant-owned | Composite dataset/tenant FK, forced RLS, tenant-prefixed object-storage path | Download only via signed short-lived URL bound to the resolved tenant |
| Staff list/detail/mutations | geospatial + identity | `layers:read` for reads; `layers:write` for configuration, preview, publish, update, withdraw | Authenticated responses `no-store` |
| Public catalogue list/detail | geospatial | Active host tenant, `status = 'published'` only | `public, max-age=30` (bounded); tenant resolved by host, never by query parameter |
| OGC collections/items/features | geospatial | Active host tenant, published dataset, allowlisted properties, latest completed import | Same bounded host-aware cache; `Vary` on host |
| DCAT JSON-LD | geospatial | Same published-only projection as the catalogue | Same bounded host-aware cache |
| GeoJSON export (async) | geospatial + worker | Tenant context from the queue/outbox row, never from the browser; idempotent consumer | Signed short-lived URL; object key prefixed with tenant ID |
| Realtime rooms/jobs | none in this slice | No new room, subscription, topic or background job for publication | Not applicable |

## Required negative tests

- Tenant A reads and mutates its own dataset; tenant B receives 404 for direct detail and mutation, and cannot infer it through list, search, OGC collections, DCAT or cache.
- A read-only role (`viewer`) cannot write; an operator without `layers:write` cannot publish, update or withdraw.
- Missing/invalid tenant context, cross-tenant foreign keys, stale `expectedVersion` and replayed mutations fail closed.
- Public responses from both tenants contain only their own published datasets and allowlisted properties; no raw `layer_features.properties`, staff notes, private metadata, personal data or internal identifiers leak.
- Withdrawing a dataset removes it from every authoritative public query immediately; a cached copy may persist only until the documented bounded TTL.
- Tests use the restricted application database role, not a table owner or superuser.
- A public request with a client-supplied tenant ID or slug in the query string is ignored; only the trusted host resolves the tenant.
