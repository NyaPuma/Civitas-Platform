# ADR-0015: Public open data catalogue ownership

- **Status:** Proposed
- **Date:** 2026-12-28
- **Owners:** Civitas engineering
- **Related decisions:** ADR-0014 business directory in geospatial service; ADR-0012 editorial architecture choices

## Context

Municipalities need to publish selected geospatial layers as public open datasets with DCAT-AP metadata and an OGC API - Features Core-shaped read-only interface. The dataset metadata is geographically oriented and its only source type in this phase is an existing geospatial layer. We must decide which bounded context owns the dataset catalogue: the geospatial service, the content service, or a new dedicated catalogue microservice.

## Options considered

### A — Geospatial bounded context (selected)

Add a generic tenant-owned `open_data_datasets` aggregate and a geospatial source relation to an existing layer in the geospatial database. Expose authenticated staff routes and anonymous public OGC/DCAT routes from the existing geospatial service. Build the catalogue and staff journeys in the existing web application.

**Operational costs:** Smallest coherent vertical slice. Reuses existing ownership, RLS, PostGIS, Redis, host resolution, outbox/NATS worker, object storage and deployment topology. No new service, database, broker, cache or realtime gateway to deploy, monitor or scale.

**Failure modes:** A geospatial database or service outage affects both internal layers and the public catalogue simultaneously; there is no fault isolation between internal GIS operations and public open-data reads. Cache invalidation must coordinate dataset mutations and layer imports within the same service.

**Revisit condition:** Move metadata to another bounded context if a second non-geospatial source type is introduced and cross-service synchronization becomes worse than the duplication cost, or if measured load or fault-isolation requirements justify independent scaling.

### B — Content-owned catalogue metadata

Keep dataset metadata and workflow in the content service and call geospatial for features.

**Operational costs:** Better separation of editorial metadata from GIS, but introduces cross-service contracts, synchronization, failure handling and cache invalidation for a capability that currently has one source type. Requires a new synchronous dependency from content to geospatial (or vice versa) and distributed transaction compensation for publish/withdraw.

**Failure modes:** A content-to-geospatial call failure during publication can leave metadata and features inconsistent; cache invalidation spans two services; a geospatial outage degrades the public catalogue even when metadata is healthy, and vice versa.

**Revisit condition:** Reconsider if dataset metadata grows to include non-geospatial source types owned by the content service, or if editorial-style workflow (review/approval) is required for publication.

### C — New catalogue microservice

Create a separate catalogue service and data boundary.

**Operational costs:** Clean long-term separation for many source types, but duplicates tenancy, API, cache, observability and deployment concerns without a demonstrated scaling or fault-isolation need. Adds a new deployable, a new database (or shared-database coupling), new health checks and new runbooks.

**Failure modes:** Introduces a new failure domain and network hop between the catalogue and geospatial services; cross-service calls for feature data add latency and partial-failure modes; tenancy and RLS must be re-implemented or carefully shared.

**Revisit condition:** Justified when multiple source types with different scaling profiles or security boundaries exist, or when the catalogue must scale independently of geospatial workloads.

## Decision

The dataset catalogue belongs to the existing geospatial bounded context for this phase (Option A). The dataset aggregate and source relation are designed generically so another existing service can own a future source type without another catalogue service. No new microservice, database engine, broker, cache or realtime gateway is introduced.

## Consequences

- The geospatial service owns dataset metadata alongside layers, features, imports and business listings; staff reuse `layers:read`/`layers:write` permissions.
- Public OGC/DCAT routes are host-scoped under `/open-data` on the existing geospatial service; the web application consumes them through validated BFF helpers.
- Bounded GeoJSON exports reuse the existing outbox/NATS/worker/object-storage path; no new asynchronous contract for metadata publication.
- The deployment remains the existing small Compose topology; scaling is independent per existing service when measured load requires it.

## Verification

Test every allowed and forbidden publication transition, stale versions, read-only restrictions, cross-tenant access, property allowlist enforcement, OGC link generation, bbox validation, pagination, ETags, cache-key isolation, DCAT JSON-LD structure, export idempotency and failure handling, and public deep scans for internal fields.
