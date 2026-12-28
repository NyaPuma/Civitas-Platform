# Public open data catalogue and geospatial interoperability

Status: Draft for owner approval

Date: 2026-12-28

Scope: Tenant-controlled publication of existing geospatial layers as public datasets, a public catalogue, and a read-only standards-based geospatial API.

## Intent

Each municipality must be able to choose which of its own spatial datasets become public, describe them with reusable European public-sector metadata, and consume them through documented interfaces. Internal layers and their properties must remain private unless a tenant intentionally publishes a safe public projection.

The capability is intended to support DCAT-AP 3.0.1 metadata exchange, OGC API - Features Part 1: Core 1.0.1 access, and an assessment of applicable INSPIRE themes. It does not claim formal standards certification or INSPIRE compliance without separate conformance validation.

## Goals

- Provide staff with an explicit draft, preview, publish, update, and withdraw workflow for tenant-owned layers.
- Provide each active tenant with a public `/open-data` catalogue with search, filters, pagination, detail pages, licences, publishers, update frequency, downloads, and API links.
- Expose only published datasets and only properties explicitly allowed for public projection.
- Provide a read-only OGC API - Features Core-shaped interface with landing, conformance, collections, collection metadata, items, individual features, bounding-box filtering, pagination, and navigation links.
- Provide machine-readable DCAT-AP 3.0.1 JSON-LD metadata derived from the same public projection.
- Preserve tenant isolation through the database, service, cache, HTTP, frontend, jobs, and tests.
- Reuse the existing Civic Record design system and all 53 locale catalogues.

## Non-goals

- No new microservice, database engine, broker, cache, or realtime gateway in this phase.
- No write access through the public API and no publication of arbitrary internal layer properties.
- No automatic publication of existing layers, staff notes, private metadata, personal data, or internal identifiers.
- No draft OGC API parts, WFS/WMS implementation, or claim of full DCAT/INSPIRE conformance.
- No unrelated product features or redesign of the Civic Record visual identity.

## Anti-goals

- A public request must never select a tenant from a client-supplied tenant ID.
- A cache key, HTTP cache entry, search result, feature query, or export must never be able to serve one tenant's data to another.
- Withdrawing a dataset must not leave a long-lived publicly visible copy.
- An upstream or database failure must not be rendered as an empty official catalogue.
- A machine-translated locale must be represented as a draft, not as reviewed professional translation.

## Current state

Observed in the repository:

- `apps/geospatial/migrations/001_init.sql` defines tenant-owned `layers`, `layer_features`, import jobs, forced RLS, tenant composite relations, and a GiST geometry index.
- `apps/geospatial/src/layers.ts` provides authenticated, tenant-scoped layer and viewport queries. Its feature projection returns raw properties and is not a safe public projection.
- `apps/geospatial/src/routes/public.ts` resolves active tenants from the request host and exposes only specific public projections. It has no generic layer or dataset route.
- `apps/geospatial/src/app.ts` already wires PostgreSQL, Redis, tenant quotas, host resolution, and public routes into the geospatial service.
- `packages/db/src/with-tenant.ts` supplies transaction-local tenant and actor context. Existing migrations enable and force RLS.
- `apps/web/src/app/` has no open-data route. Existing public and staff pages, Civic Record components, response validation, and locale tests provide the frontend conventions to reuse.
- `apps/web/messages/` contains 53 catalogues. `en-GB` is the source, `pt-PT` is the Portuguese (Portugal) catalogue, and the other 51 are machine-translated drafts.
- No dataset aggregate, dataset-to-layer publication relation, DCAT document, OGC API Features endpoint, or open-data frontend was found.

## Approaches considered

### A — Extend the geospatial bounded context (selected)

Add a generic tenant-owned dataset aggregate and publication metadata to the geospatial database, with a geospatial source relation to an existing layer. Expose authenticated staff routes and anonymous public OGC/DCAT routes from the existing geospatial service. Build the catalogue and staff journeys in the existing web application.

Trade-offs: smallest coherent vertical slice; reuses existing ownership, RLS, PostGIS, Redis, host resolution, and deployment topology. The dataset metadata is geographically oriented initially, but the aggregate and source relation are designed so another existing service can own a future source type without another catalogue service.

### B — Content-owned catalogue metadata

Keep dataset metadata and workflow in the content service and call geospatial for features.

Trade-offs: better separation of editorial metadata from GIS, but introduces cross-service contracts, synchronization, failure handling, and cache invalidation for a capability that currently has one source type. Not selected.

### C — New catalogue microservice

Create a separate catalogue service and data boundary.

Trade-offs: clean long-term separation for many source types, but duplicates tenancy, API, cache, observability, and deployment concerns without a demonstrated scaling or fault-isolation need. Not selected.

## Owner-confirmed decision

- The dataset catalogue belongs to the existing geospatial bounded context for this phase. This choice was selected by the owner after reviewing the three approaches.
- A dedicated ADR must record the alternatives, operational costs, failure modes, and the conditions that would justify moving metadata to another bounded context later.

## Proposed design

The following details are proposals for approval, not claims that they have already been implemented.

### Domain and persistence

- Add a forward-only geospatial migration for a generic `open_data_datasets` aggregate and a geospatial source relation. Do not alter existing migrations.
- Dataset metadata includes an immutable public slug, title, description, keywords, categories, publisher and contact details, spatial and temporal coverage, licence, distribution formats, update frequency, provenance, property allowlist, publication state, optimistic version, and timestamps.
- Publication states are `draft`, `published`, and `withdrawn`. Existing layers have no dataset row and remain private by default.
- The geospatial source relation references both tenant and layer with composite ownership constraints. A dataset can initially select one layer; the generic dataset aggregate leaves room for additional source-specific relations later.
- Use tenant-leading indexes and forced RLS on every new tenant-owned table. Preserve the existing tenant transaction helper and restricted runtime roles.
- Store the public property allowlist as validated structured data. Never return the raw `layer_features.properties` object to a public client.

### Permissions and lifecycle

- Reuse `layers:read` for staff dataset reads and `layers:write` for configuration, preview, publish, update, and withdraw in the first version, matching the existing geospatial role model. `viewer` remains read-only; `operator` and `tenant_admin` receive write access through the existing role matrix.
- Every privileged route checks the verified principal, current tenant context, permission, and dataset ownership. A missing or ambiguous tenant fails closed.
- Publishing is an explicit transition from `draft` or `withdrawn` to `published`; withdrawal is an explicit transition to `withdrawn`. Updates use `expectedVersion` to prevent lost updates.
- Preview uses the same public projection as the published API but requires staff authentication and never changes visibility.
- Publication, modification, and withdrawal invalidate or version the relevant tenant cache entries after commit. A withdrawn dataset is excluded from every authoritative public query immediately; only the documented bounded HTTP/Redis cache expiry can delay removal from an intermediary.

### Public catalogue and staff frontend

- Public web routes: `/open-data` and `/open-data/datasets/[slug]`.
- Staff management route: `/workspace/open-data`, separate from the anonymous portal and guarded by session and permission checks.
- The public page supports full-text search, category and keyword filters, spatial coverage, publisher and licence metadata, update frequency, modification date, downloads/API links, pagination, and dataset detail pages.
- The staff journey supports layer selection, metadata configuration, property allowlist editing, preview, publication state, update, and withdrawal.
- Compose pages with the existing Civic Record primitives and shared CSS vocabulary. Preserve semantic HTML, keyboard navigation, visible focus, responsive layouts, logical properties for RTL, and screen-reader status announcements.
- Provide explicit empty, loading, error, unavailable, and permission-denied states. Upstream failures must produce an unavailable state rather than an empty feed.
- Add every new message key to all 53 catalogues with ICU-placeholder parity. Write `pt-PT` in Portuguese (Portugal); mark the other machine-translated additions as drafts in the catalogue documentation.

### Public service API

The geospatial service will expose host-scoped public routes under an `/open-data` API base. The web application will consume them through validated server-side helpers; no authenticated internal route will be proxied publicly.

- Dataset listing: a dedicated tenant-scoped endpoint with full-text `q`, category, keyword, `limit`, and `offset` parameters. The web BFF validates its response and never filters OGC collections in the browser to provide catalogue search.
- OGC API landing: API title, links, and only the conformance classes actually implemented.
- Conformance declaration: verified Core conformance URIs only; no draft capabilities.
- Collections listing and individual collection metadata for published datasets only.
- Collection items and individual feature retrieval with stable tenant-scoped collection slugs and feature identifiers. Public items come only from the latest completed import for the source layer, so historical imports are not served as current features. Use the source GeoJSON ID when present and the feature row UUID otherwise; IDs for features without a source ID can change when a new import version is published. This limitation is documented rather than changing existing import behaviour.
- GeoJSON FeatureCollection and Feature responses in WGS 84 longitude/latitude order with `application/geo+json` where applicable.
- Bounded `limit` and `offset` pagination, `next`/`prev` navigation links, and validated `bbox` queries with explicit antimeridian and invalid-range handling.
- Bounded GeoJSON dataset download: synchronous responses stay within configured feature and byte limits; larger exports use the existing async worker and tenant-prefixed object storage with signed, short-lived download URLs. Export jobs carry validated tenant context, are idempotent, have bounded retries and dead-letter handling, and never expose internal properties.
- Documented 400 validation errors, 404 for unknown or non-published resources, 429 rate limiting, and generic 503 failure responses without internal details.
- DCAT-AP 3.0.1 JSON-LD catalog and dataset exports derived from the same sanitized metadata. Include Dataset, Distribution, Publisher, licence, temporal/spatial coverage, and API/download links where supported. Run structural and profile-oriented tests, but do not label the result certified without a conformance validator.
- Assess INSPIRE themes from actual tenant layer categories and metadata. Record applicable themes and gaps; do not invent theme mappings or claim INSPIRE compliance.

### Tenant, cache, and failure boundaries

- Resolve public tenants only through the trusted hostname path already used by the service. Never accept a tenant ID or tenant slug as proof of access. Unknown, ambiguous, and suspended tenants fail closed.
- The deployment runbook must require the edge proxy to sanitize or overwrite forwarded host headers. Tests must cover untrusted forwarded-host input and trusted-proxy behaviour.
- Use Redis keys containing at least the resolved tenant ID, dataset identity, publication version, layer version, and normalized query parameters. Include the tenant in every invalidation operation. A completed layer import advances the layer version and invalidates or versions the published dataset representations; the latest completed import becomes authoritative without changing the worker's existing append behaviour.
- Use bounded pagination and query limits, tenant/layer indexes plus the existing GiST index, statement timeouts, and bounded result sizes. Export requests have explicit feature and byte limits and use bounded asynchronous work when necessary.
- Add explicit per-tenant and per-client public API rate limiting using the existing Redis quota primitives or a bounded fail-closed fallback. Return `Retry-After` on 429.
- Support ETag and Last-Modified for stable public representations, conditional 304 responses, and bounded cache TTLs. Set host-aware HTTP cache variation and document the intermediary cache key requirement.
- Do not add a new realtime topic in the first version. Existing realtime messages remain hints; public API and database responses remain authoritative. Dataset mutation invalidation is synchronous after commit, with versioned keys and TTL as the fallback.
- No new asynchronous message is required for metadata publication. Existing import/outbox flows remain unchanged. Bounded GeoJSON exports use the existing outbox, NATS, worker, and object-storage patterns with a tenant-scoped export contract, idempotent consumers, bounded retries, dead-letter handling, and signed short-lived URLs.

### Performance and operations

- Initial budgets are hypotheses until measured: default page size 50, maximum page size 100, bounded bbox result sets, short public cache TTLs, and per-tenant request quotas.
- Reuse the existing PostgreSQL pool, PostGIS indexes, Redis, observability, Compose topology, and geospatial health checks.
- Add a load-test plan for catalogue search, bbox item queries, concurrent tenants, cache invalidation, and Redis/PostgreSQL degradation. Record measured results separately from budgets.
- Document migration, rollback, cache invalidation, rate-limit tuning, proxy host handling, and withdrawal behaviour in the geospatial runbook.

## Required architecture deliverables before implementation

After design approval and before product code, create or update the repository's required architecture material:

- Target architecture and service boundaries.
- Tenant ownership and isolation matrix.
- Realtime event catalogue and authorization rules, explicitly recording that no new topic is required in this phase.
- Async message contracts and failure policies, including the existing import flow, the bounded GeoJSON export contract, and the no-new-message decision for metadata publication.
- Data and cache strategy, including tenant keys, TTLs, invalidation, and staleness.
- Performance budgets and load-test plan.
- Deployment topology and operational runbook.
- ADR comparing geospatial ownership with content ownership and a separate service, plus the relevant persistence and public-API choices.

## Verification plan

- Unit tests for schemas, lifecycle transitions, public projections, allowlist enforcement, DCAT JSON-LD structure, OGC link generation, bbox validation, pagination, ETags, and cache-key isolation.
- Geospatial integration tests with at least two tenants using overlapping dataset identifiers and different publication states. Cover private-by-default layers, publish/update/withdraw, permissions, suspended tenants, cross-tenant reads and writes, property exclusion, spatial filtering, invalid input, cache invalidation, rate limits, and service failures.
- Web unit and BFF tests for response validation, unavailable states, public/staff separation, and locale parity.
- Playwright journeys for staff configuration and preview through publication, public discovery and detail, withdrawal, mobile layout, keyboard navigation, accessibility, and visual regression.
- Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run e2e -w @civitas/web` when the full stack is available. Report any skipped or unexecuted test explicitly.
- Run `node Scripts/check-project-terms.mjs` before every commit and pull request.

## What is left to the builder

- Final table and column names, constraints, and migration contents.
- Exact public route base and response examples after checking the official OGC Core conformance URIs.
- Final cache TTL, quota defaults, and load-test measurements.
- Final INSPIRE theme assessment based on real fixtures rather than assumptions.
- Implementation plan following this approved design, using the repository's writing-plans convention.
