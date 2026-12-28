# Public Open Data Catalogue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a tenant-controlled public open-data catalogue and read-only geospatial interoperability API by extending the existing geospatial bounded context.

**Architecture:** Add generic dataset/publication metadata and geospatial source relations to the geospatial database, with authenticated staff routes and anonymous public catalogue, OGC, DCAT, and export routes in the same service. Reuse the existing web BFF, Civic Record components, PostgreSQL/PostGIS, Redis, outbox/NATS worker, and object storage; extract the existing storage helper into a shared package rather than creating another service.

**Tech Stack:** TypeScript, Fastify, Next.js, PostgreSQL/PostGIS, Redis, NATS JetStream, Zod, Vitest, Playwright, DCAT-AP 3.0.1 JSON-LD, OGC API - Features Part 1 Core 1.0.1.

**Spec:** `docs/superpowers/specs/2026-12-28-open-data-catalogue-design.md`

## Global Constraints

- The geospatial bounded context owns dataset metadata in this phase; no new microservice.
- Existing layers are private by default; publication is explicit and every public feature property requires an allowlist entry.
- Public tenant identity comes only from the trusted hostname path; unknown, ambiguous, and suspended tenants fail closed.
- Every tenant-owned table, query, relation, cache key, export, and test fixture is tenant-scoped; preserve forced RLS and `withTenantTransaction`.
- Use forward-only migrations and the existing PostgreSQL, PostGIS, Redis, NATS, and Compose topology.
- Do not expose raw feature properties, staff notes, private metadata, personal data, or internal database fields publicly.
- Use bounded pagination/query/export limits, tenant-aware cache keys and invalidation, explicit public rate limits, and authoritative database/API responses.
- Reuse `layers:read` and `layers:write`; no new role or permission is required in this phase.
- Public GeoJSON is WGS 84 longitude/latitude; declare only implemented, verified OGC Core conformance classes and do not claim certification.
- Add all new UI messages to all 53 catalogues with key/ICU-placeholder parity; `en-GB` is source and `pt-PT` is Portuguese (Portugal).
- Preserve the Civic Record visual identity and the distinction between public and authenticated surfaces.
- Run `node Scripts/check-project-terms.mjs` before every commit and pull request.

## Review Focus

1. Cross-tenant host, collection, feature, cache, and export access must fail closed; pinned by Tasks 4–6 integration tests with overlapping tenant identifiers.
2. Draft, withdrawn, suspended, and private-layer data must remain invisible, and non-allowlisted properties must never appear; pinned by Tasks 4–5 projection and lifecycle tests.
3. A new layer import must make the latest completed import authoritative without stale public duplicates; pinned by Task 5 re-import/version/cache tests.
4. Invalid bbox/pagination, quota exhaustion, Redis/PostgreSQL failure, and export failure must produce bounded, documented responses; pinned by Tasks 5–6 failure tests.
5. Locale parity, keyboard/accessibility behaviour, and upstream-unavailable states must not regress; pinned by Tasks 7–8 web tests.

## File map

| Area | Files |
|---|---|
| Design and architecture | `docs/superpowers/specs/2026-12-28-open-data-catalogue-design.md`; `docs/superpowers/plans/2026-12-28-open-data-catalogue.md`; `docs/architecture/open-data*.md`; `docs/architecture/adr/ADR-0015-open-data-catalogue.md` |
| Contracts | `packages/contracts/src/open-data.ts`; `packages/contracts/src/events.ts`; `packages/contracts/src/index.ts`; `packages/contracts/test/open-data.test.ts` |
| Shared storage | `packages/object-storage/`; `apps/documents/src/storage.ts`; `apps/documents/src/config.ts`; workspace manifests and lockfile |
| Geospatial persistence/domain | `apps/geospatial/migrations/008_open_data_catalogue.sql`; `apps/geospatial/src/open-data.ts`; `apps/geospatial/src/open-data-features.ts`; `apps/geospatial/src/open-data-dcat.ts`; `apps/geospatial/src/open-data-cache.ts` |
| Geospatial routes/configuration | `apps/geospatial/src/routes/open-data.ts`; `apps/geospatial/src/routes/open-data-public.ts`; `apps/geospatial/src/app.ts`; `apps/geospatial/src/config.ts` |
| Export worker | `apps/worker/src/open-data-export.ts`; `apps/worker/src/nats.ts`; `apps/worker/src/app.ts`; `apps/worker/src/config.ts` |
| Web | `apps/web/src/lib/open-data.ts`; `apps/web/src/app/open-data/`; `apps/web/src/app/workspace/open-data/`; `apps/web/src/app/api/public/open-data/`; `apps/web/src/app/api/open-data/`; `apps/web/src/components/open-data-*.tsx`; `apps/web/messages/` |
| Tests and operations | Geospatial/worker unit and integration tests; `apps/web/src/lib/open-data.test.ts`; `apps/web/e2e/open-data.spec.ts`; existing accessibility/visual suites; `README.md`; `SECURITY.md`; `docs/operations/` |

## Task 1: Architecture and design records

**Files:** Create the design, plan, architecture documents, and ADR listed in the file map; update `README.md` only with links and accurate status.

- [ ] Write the target service boundaries, tenant ownership/isolation matrix, realtime catalogue (no new topic), async contracts (including export failure policy), data/cache strategy, performance/load plan, and deployment/runbook.
- [ ] Write ADR-0015 comparing geospatial ownership, content ownership, and a separate catalogue service, including operational costs and failure modes.
- [ ] Run `node Scripts/check-project-terms.mjs` and `git diff --check`; expected: both pass.
- [ ] Commit the documentation with the required Mistral Vibe co-author trailer.

## Task 2: Contracts

**Files:** `packages/contracts/src/open-data.ts`, `packages/contracts/src/events.ts`, `packages/contracts/src/index.ts`, `packages/contracts/test/open-data.test.ts`.

**Interfaces:**
- `OpenDataDataset`, `OpenDataDatasetInput`, `OpenDataDatasetListResponse`, `OpenDataPublicDataset`, `OpenDataFeatureQuery`, and `OpenDataExportJob` schemas/types.
- `buildOpenDataExportRequestedEvent(tenantId, datasetId, exportId): EventEnvelope` with event type `geospatial.open-data-export.requested`.

- [ ] Write contract tests for publication states, licence/update-frequency values, property allowlists, bounded query schemas, and export event envelopes.
- [ ] Run `npm test -w @civitas/contracts -- --testNamePattern=open-data` and confirm the expected failure.
- [ ] Implement the schemas/types and event type.
- [ ] Run `npm test -w @civitas/contracts` and `npm run typecheck -w @civitas/contracts`; expected: pass.
- [ ] Run the naming checker and commit the contracts.

## Task 3: Shared storage foundation

**Files:** `packages/object-storage/`, `apps/documents/src/storage.ts`, `apps/documents/src/config.ts`, workspace manifests and lockfile.

**Interfaces:** Shared storage exports `StorageConfig`, `Storage`, `createStorage`, `ensureBucket`, `uploadObject`, `presignDownload`, and `deleteObject` using the existing AWS SDK versions.

- [ ] Write a failing storage test for tenant-prefixed object keys and signed-download behaviour.
- [ ] Extract the documents storage helper into the shared package without changing its public behaviour and add the upload helper.
- [ ] Run the storage tests and `npm run typecheck -w @civitas/documents`; expected: pass.
- [ ] Run the naming checker and commit the shared storage foundation.

## Task 4: Dataset persistence and staff domain/API

**Files:** `apps/geospatial/migrations/008_open_data_catalogue.sql`, `apps/geospatial/src/open-data.ts`, `apps/geospatial/src/routes/open-data.ts`, `apps/geospatial/src/app.ts`, geospatial integration tests and helpers.

**Interfaces:**
- `createOpenDataDataset(pool, context, input): Promise<OpenDataDataset>`.
- `updateOpenDataDataset(pool, context, datasetId, input, expectedVersion): Promise<OpenDataDataset>`.
- `transitionOpenDataDataset(pool, context, datasetId, transition, expectedVersion): Promise<OpenDataDataset>`.
- `listStaffOpenDataDatasets(pool, context, query): Promise<OpenDataDatasetListResponse>`.
- Tables `open_data_datasets`, `open_data_dataset_layers`, and `open_data_export_jobs` with tenant composite keys and forced RLS.

- [ ] Write failing integration tests for draft creation, layer ownership, property allowlist validation, publish/update/withdraw transitions, stale versions, viewer denial, and cross-tenant access using two tenants with the same dataset slug.
- [ ] Run `npm test -w @civitas/geospatial -- --testNamePattern=open-data` and confirm the expected failure.
- [ ] Add the forward-only migration and implement the domain functions and authenticated routes using `withTenantTransaction`, explicit tenant predicates, and `layers:read`/`layers:write`.
- [ ] Run the focused integration tests and `npm run typecheck -w @civitas/geospatial`; expected: pass.
- [ ] Run the naming checker and commit the vertical staff slice.

## Task 5: Public catalogue, OGC, DCAT, cache, and spatial queries

**Files:** `apps/geospatial/src/open-data-features.ts`, `apps/geospatial/src/open-data-dcat.ts`, `apps/geospatial/src/open-data-cache.ts`, `apps/geospatial/src/routes/open-data-public.ts`, public route/configuration wiring, unit and integration tests.

**Interfaces:**
- `listPublicOpenDataDatasets(pool, tenantId, filters, pagination): Promise<OpenDataDatasetListResponse>`.
- `listPublicOpenDataFeatures(pool, tenantId, collectionId, query): Promise<OpenDataFeatureCollection>`.
- `getPublicOpenDataFeature(pool, tenantId, collectionId, featureId): Promise<OpenDataFeature>`.
- `buildOpenDataDcatDataset(dataset, baseUrl): OpenDataDcatDataset`.
- Public routes under `/open-data`: dataset listing/detail, OGC landing/conformance/collections/items/feature, DCAT JSON-LD, and download links.

- [ ] Write failing unit tests for GeoJSON coordinate order, allowlisted projections, DCAT structure, OGC links, bbox validation, pagination, ETags, and tenant-qualified cache keys.
- [ ] Write failing integration tests for published-only discovery, search/filters, latest-completed-import features, individual features, cross-tenant 404s, suspended hosts, withdrawal, cache invalidation, rate limiting, and upstream/database failures.
- [ ] Implement the public projections, dedicated dataset listing endpoint, OGC Core-shaped resources, DCAT JSON-LD, bounded spatial queries, explicit public quota hook, and tenant/version cache invalidation. Do not reuse raw authenticated layer feature responses.
- [ ] Run focused geospatial unit/integration tests and typecheck; expected: pass. Record any environment-gated suite that did not execute.
- [ ] Run the naming checker and commit the public read slice.

## Task 6: Bounded GeoJSON exports

**Files:** `apps/worker/src/open-data-export.ts`, `apps/worker/src/nats.ts`, `apps/worker/src/app.ts`, `apps/worker/src/config.ts`, geospatial export routes/domain additions, shared storage wiring, worker integration tests.

**Interfaces:**
- `createOpenDataExport(pool, tenantId, datasetSlug): Promise<OpenDataExportJob>`.
- `processOpenDataExport(deps, input: { tenantId: string; exportId: string }): Promise<void>`.
- Export states `queued`, `running`, `completed`, `failed`; synchronous downloads remain within configured feature/byte limits and larger jobs use the existing outbox/NATS/worker path.

- [ ] Write failing tests for small synchronous GeoJSON download, large queued export, idempotent replay, tenant-prefixed object keys, signed URL expiry, allowlist enforcement, cross-tenant export denial, retry/dead-letter behaviour, and storage failure.
- [ ] Implement export persistence, route/status handling, worker consumer, shared storage upload/presigning, and bounded feature/byte limits. Reuse the existing event envelope and outbox relay; do not add a new broker or service.
- [ ] Run focused worker/geospatial tests and typechecks; expected: pass, with any skipped integration test reported.
- [ ] Run the naming checker and commit the export slice.

## Task 7: Web BFF, public catalogue, and staff journeys

**Files:** Web helpers, routes, components, and styles listed in the file map; update navigation only through existing permission-aware patterns.

- [ ] Write failing web tests for validated public responses, explicit unavailable states, public/staff separation, staff permission denial, and dataset detail rendering.
- [ ] Implement server-side host-forwarding helpers and thin BFF routes; build `/open-data`, dataset detail, and `/workspace/open-data` using Civic Record primitives and accessible native forms.
- [ ] Implement search/filter/pagination controls, preview, publish/update/withdraw actions, download/API links, loading/error/empty states, mobile layouts, focus management, RTL-safe styling, and screen-reader announcements.
- [ ] Run focused web unit tests and typecheck; expected: pass.
- [ ] Run the naming checker and commit the frontend slice.

## Task 8: Locales, browser journeys, and regression coverage

**Files:** All `apps/web/messages/*.json`, `apps/web/messages/README.md`, web unit tests, `apps/web/e2e/open-data.spec.ts`, existing accessibility and visual suites, and two-tenant fixtures.

- [ ] Add source messages in `en-GB`, write `pt-PT`, and add draft translations to the other 51 catalogues with identical keys and ICU placeholders.
- [ ] Run `npm test -w @civitas/web -- --testNamePattern=messages` and the locale contract tests; expected: pass with exactly 53 catalogs.
- [ ] Add Playwright coverage for staff configure → preview → publish → public search/detail → withdraw, mobile and keyboard journeys, axe checks, and visual regression. Use two tenants with overlapping dataset slugs and different states.
- [ ] Run focused browser tests when the full stack is available; otherwise record the exact unexecuted command and reason.
- [ ] Run the naming checker and commit locale/test coverage.

## Task 9: Documentation, full verification, and pull request

**Files:** `README.md`, `SECURITY.md`, `docs/operations/testing.md`, `docs/operations/worker-runbook.md`, geospatial architecture/runbook documents, roadmap status if verified, and the feature branch.

- [ ] Update API/publication, security, caching, deployment, migration, rollback, and testing documentation with actual supported scope and known limitations.
- [ ] Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run e2e -w @civitas/web`; record exact exit statuses and any unexecuted or environment-skipped tests.
- [ ] Run `node Scripts/check-project-terms.mjs`, inspect the complete diff for secrets, debug code, unrelated files, and restricted identifiers, then commit focused changes.
- [ ] Push the feature branch, create the detailed pull request with the ten sections requested by the owner, and verify GitHub Actions. Do not push or merge `main` directly.
