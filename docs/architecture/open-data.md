# Public open data catalogue slice

- **Status:** Proposed
- **Date:** 2026-12-28
- **Scope:** Tenant-controlled publication of existing geospatial layers as public datasets, a public catalogue, and a read-only standards-based geospatial API (OGC API - Features Core-shaped, DCAT-AP 3.0.1 JSON-LD).

## Problem and acceptance criteria

Municipalities need to choose which of their own spatial datasets become public, describe them with reusable public-sector metadata, and consume them through documented interfaces. Internal layers and their properties must remain private unless a tenant intentionally publishes a safe public projection. The first vertical slice must prove:

1. Staff with `layers:write` create a dataset from one of their own layers, configure metadata and a property allowlist, preview, publish, update, and withdraw it.
2. Every active tenant gets a public `/open-data` catalogue with search, filters, pagination, detail pages, licences, publishers, update frequency, downloads, and API links.
3. Only published datasets are visible publicly, and only properties explicitly allowed for public projection are ever returned.
4. A read-only OGC API - Features Core-shaped interface exposes landing, conformance, collections, collection metadata, items, individual features, bounding-box filtering, and pagination.
5. Machine-readable DCAT-AP 3.0.1 JSON-LD metadata is derived from the same public projection.
6. Tenant isolation is preserved through the database, service, cache, HTTP, frontend, jobs, and tests; a public request never selects a tenant from a client-supplied tenant ID.
7. Withdrawing a dataset removes it from every authoritative public query immediately; only bounded HTTP/Redis cache expiry can delay removal from an intermediary.

## Target architecture and service boundaries

- `apps/geospatial` owns the new `open_data_datasets` aggregate, the geospatial source relation to an existing `layers` row, and `open_data_export_jobs` in the geospatial PostgreSQL database. It exposes authenticated staff routes and anonymous public catalogue, OGC, DCAT, and export routes under an `/open-data` API base.
- `apps/web` renders the public `/open-data` catalogue, dataset detail pages, and the staff `/workspace/open-data` management route through thin validated BFF proxies. It owns no open-data business data.
- `apps/worker` consumes the existing outbox/NATS path for bounded GeoJSON exports when synchronous responses exceed configured feature/byte limits. No new broker, consumer, or service is added.
- No new deployable service, database engine, broker, cache, or realtime gateway is introduced in this phase. The existing PostgreSQL/PostGIS, Redis, NATS JetStream, object storage, and Compose topology are reused.
- The dataset aggregate and source relation are generic: another existing service can own a future non-geospatial source type without another catalogue service.

## Data ownership

| Entity | Owner | Visibility |
|---|---|---|
| Open data dataset (metadata, publication state, property allowlist) | geospatial | Staff via authenticated tenant context; public only when `published` |
| Dataset-to-layer source relation | geospatial | Staff only; composite tenant/layer ownership constraint |
| Export job | geospatial | Staff via authenticated tenant context; download via signed short-lived URL |
| Published feature projection | geospatial | Public only for allowlisted properties of the latest completed import |
| DCAT JSON-LD document | geospatial | Public, derived from the same sanitized metadata |

## Communication and failure model

Staff mutations and public reads are synchronous HTTP with short deadlines. Dataset metadata publication requires no asynchronous message. Bounded GeoJSON exports larger than the synchronous limits use the existing outbox, NATS JetStream, worker, and tenant-prefixed object storage with signed short-lived download URLs. Upstream or database failure produces an explicit unavailable state, never an empty official catalogue. Realtime is not used: existing realtime messages remain hints and the public API and database responses remain authoritative.

## Deployment and rollback

Apply the forward-only geospatial migration `008_open_data_catalogue.sql`, restart geospatial, worker, and web, and run focused integration/browser tests. No worker relay configuration change is required beyond the existing outbox pattern. Roll back application code first; the additive tables may remain without being referenced. See `open-data-deployment.md` and ADR-0015 for detailed failure modes.
