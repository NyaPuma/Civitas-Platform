# Live Map and Municipal Services Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. No tracking files are kept in the repository for this phase.

**Goal:** Make the map the always-on centre of Civitas: a public live map on `/` with pulsing pins updated over WebSocket, the operational map in `/workspace`, one page per municipal service (alerts, roads, events, suggestions, support points, services directory), and moderated anonymous citizen reports by clicking the map.

**Architecture:** Operations gains located incidents (`geometry`, `source`, `report_category`, `road_closure` type) and a sanitized public pin projection; content gains published events; the realtime gateway adds an anonymous, host-scoped `public-map` hint topic (clients refetch the projection - sanitization lives in one place). The web app renders pulse markers on both maps and the service pages on the existing Civic Record shell.

**Tech Stack:** TypeScript, Fastify, PostgreSQL/PostGIS, Redis, NATS, Next.js 16, MapLibre, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-live-map-municipal-services-design.md`

## Global Constraints

- Stacked on `feat/domain-localization` (`apps/web/src/lib/domain-labels.ts` must exist; verify before Task 1).
- Tenant identity is always server-resolved from the host or session; never a client-supplied tenant id. Anonymous endpoints fail closed on unknown hosts.
- Citizen reports are private until staff accept them (`active`); staff-created located incidents are public immediately. The public projection never carries free text, descriptions or personal data.
- API and database values stay canonical English; labels are presentation only (domain-label module).
- All interface copy goes through the 53 catalogs with parity; `pt-PT` is hand-written, the other 51 are machine translations awaiting native review.
- Pulse animation honours `prefers-reduced-motion`; status is never colour-only.
- No horizontal overflow at 390×844 or 1366×900; RTL via logical properties.
- Planted PostGIS: provision `postgis` in the operations and content databases (init script for new volumes; documented one-time provision for existing volumes - migrator roles cannot install extensions).

## Review Focus

- An anonymous citizen pin must never appear before staff acceptance, and a resolved pin must disappear without reload.
- The public projection must leak nothing private (no description, no location text) and nothing from another tenant.
- Anonymous report abuse: bursts are rate-limited before any database write; no personal data is stored.
- The anonymous realtime connection must not consume staff quota or receive authenticated topics.
- Events must expire from the map at `ends_at` and never show drafts publicly.
- Pulse markers capped by severity (critical/high only) and disabled with reduced motion.

---

### Task 1: Located incidents and the public pin projection

**Files:**
- Modify: `packages/contracts/src/incidents.ts`
- Create: `apps/operations/migrations/005_incident_location.sql`
- Modify: `apps/operations/src/incidents.ts`, `apps/operations/src/routes/` (incident routes), `apps/operations/src/events.ts` (outbox payload unchanged)
- Modify: `infra/postgres/init/01-roles-and-databases.sql` (PostGIS for operations + content test/prod DBs)
- Test: `apps/operations/test/integration/incidents.test.ts` (extend), contracts incident schema tests

**Interfaces:**
- Produces: `INCIDENT_TYPES` gains `road_closure`; `incidentSchema.geometry: { lon: number; lat: number } | null`, `source: "staff" | "public_report"`, `reportCategory: string | null`; create/update accept optional `geometry { lon, lat }`, `type`, `severity`; `GET /public-incidents` (host-resolved) returns `PublicIncidentPin[]` = `{ reference, type, severity, status, geometry: {lon,lat}, updatedAt }` for located incidents where `source='staff'` OR `status='active'`, excluding `resolved`.
- Consumes: existing incident lifecycle and outbox.

- [ ] **Step 1: Write the failing integration tests**

- Staff creates an incident with a geometry; it appears in `GET /public-incidents` for its host with no `description`/`location` fields.
- A `public_report` incident in `reported` is absent; after staff sets `active` it appears; after `resolved` it disappears.
- Another tenant's host never returns the pin; an unknown host is 404.
- Updating type/severity/geometry with `expectedVersion` works; a stale version is 409.
- `road_closure` is accepted as a type.

- [ ] **Step 2: Run to verify they fail**

Run: `npm run migrate -w @civitas/operations && npm test -w @civitas/operations -- test/integration/incidents.test.ts`
Expected: FAIL - columns/endpoints missing.

- [ ] **Step 3: Implement**

Migration: `ALTER TABLE incidents ADD COLUMN geometry geometry(Point, 4326), ADD COLUMN source text NOT NULL DEFAULT 'staff' CHECK (source IN ('staff','public_report')), ADD COLUMN report_category text;` plus a Gist index on geometry and extend the type CHECK with `road_closure`. Provision PostGIS in both operations databases in the init script (and document the one-time `CREATE EXTENSION` for existing volumes in the runbook).
Contracts: add `road_closure`, the geometry object, `source`, `reportCategory`; create/update accept `geometry`, `type`, `severity` (update keeps status+version semantics). Service: persist/read geometry via `ST_X/ST_Y`; public route resolves the tenant from the host exactly like content's public notices, applies the visibility rule, returns pins with `cache-control: public, max-age=30`.

- [ ] **Step 4: Run the tests**

Run: `npm test -w @civitas/operations && npm run typecheck -w @civitas/operations`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/contracts/src/incidents.ts apps/operations infra/postgres/init/01-roles-and-databases.sql
git commit -m "Locate incidents and expose a sanitized public pin projection"
```

---

### Task 2: Anonymous public-map realtime topic

**Files:**
- Modify: `packages/contracts/src/realtime.ts` (add `public-map` to `REALTIME_TOPICS`), `apps/realtime/src/{gateway,config,rooms}.ts`, `apps/worker/src/` (forward incident hints to the public topic for located incidents)
- Test: `apps/realtime/test/integration/gateway.test.ts` (extend), contracts realtime tests

**Interfaces:**
- Produces: an anonymous connection (no cookie) may subscribe only to `public-map`; hint messages reach anonymous subscribers for their host tenant only; authenticated behaviour unchanged.

- [ ] **Step 1: Write the failing tests**

- Anonymous upgrade with a known host subscribes to `public-map` and receives a hint when a located incident changes; subscribing to `incidents` anonymously is rejected.
- A hint for tenant A's host is never delivered to tenant B's anonymous socket.
- Staff connections are unaffected; anonymous connections have their own quota counter.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -w @civitas/realtime -- test/integration/gateway.test.ts`
Expected: FAIL - anonymous upgrade rejected.

- [ ] **Step 3: Implement**

Gateway: when no access cookie is present, allow the upgrade only with a resolvable host tenant, mark the connection anonymous, restrict subscriptions to `public-map`, and count it against a separate anonymous per-tenant quota (`REALTIME_ANON_MAX_CONNECTIONS_PER_TENANT`, default 200). Worker: incident outbox events also publish the hint to tenant `public-map` room (include events only for located incidents, per Task 1 visibility evaluated by the gateway join condition - simpler: forward for all located incidents and let the client's refetch apply the projection rule).

- [ ] **Step 4: Run the tests**

Run: `npm test -w @civitas/realtime && npm run typecheck -w @civitas/realtime`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/contracts/src/realtime.ts apps/realtime apps/worker/src
git commit -m "Add an anonymous sanitized public-map realtime topic"
```

---

### Task 3: Live map surfaces (portal and workspace)

**Files:**
- Create: `apps/web/src/components/live-map.tsx`, `apps/web/src/lib/public-pins.ts`
- Modify: `apps/web/src/app/page.tsx`, `apps/web/src/app/workspace/page.tsx`, `apps/web/src/app/api/` (BFF proxy for the public pins), `apps/web/src/app/globals.css`, catalogs (all 53)
- Test: `apps/web/src/lib/public-pins.test.ts`, `apps/web/e2e/live-map.spec.ts` (new)

**Interfaces:**
- Consumes: Task 1 projection, Task 2 hint topic, `use-realtime` hook (extend it with an anonymous mode).
- Produces: `LiveMap` (MapLibre + HTML pulse markers, `prefers-reduced-motion` respected), the register beside the map, and `/` composing map-first with notices/documents below.

- [ ] **Step 1: Write the failing tests**

Unit (`public-pins.test.ts`): severity→pulse mapping (critical/high pulse, others static), pin filtering (resolved dropped), projection shape. E2E (`live-map.spec.ts`): a staff-created located incident pulses on `/` without reload after creation; resolving it removes the pin; at 390 px the portal has no overflow; reduced motion produces no animated markers.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -w @civitas/web -- src/lib/public-pins.test.ts && npm run e2e -w @civitas/web -- live-map.spec.ts`
Expected: FAIL - modules/pages missing.

- [ ] **Step 3: Implement**

`public-pins.ts`: fetch types + pure mapping in `lib/public-pins.ts` (never in JSX). BFF route proxies the operations public endpoint by host. `LiveMap`: MapLibre with HTML `Marker`s; pulse CSS ring keyed by severity class, disabled under reduced motion; subscribes to `public-map` hints and refetches the projection (debounced). `/`: map first viewport, register listing pins (category/severity/time, links to `/alerts`), then the existing public notices/documents sections unchanged. `/workspace`: the same pins layer added to the operational composition.

- [ ] **Step 4: Run the tests**

Run: `npm test -w @civitas/web -- src/lib/public-pins.test.ts && npm run e2e -w @civitas/web -- live-map.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/live-map.tsx apps/web/src/lib/public-pins.ts apps/web/src/lib/public-pins.test.ts apps/web/src/app apps/web/src/app/globals.css apps/web/messages apps/web/e2e/live-map.spec.ts
git commit -m "Put the live pulsing map on the portal and workspace"
```

---

### Task 4: Events (agenda) module

**Files:**
- Create: `apps/content/migrations/00N_events.sql`, content events routes/service
- Modify: `packages/contracts/src/content.ts` (event schemas)
- Create: `apps/web/src/app/events/page.tsx`, `apps/web/src/components/event-board.tsx`
- Modify: catalogs (all 53), `apps/web/src/lib/domain-labels.ts` (event category vocabulary)
- Test: `apps/content/test/integration/events.test.ts`, `apps/web/e2e/events.spec.ts`

**Interfaces:**
- Produces: `EventItem { id, title, body, category, startsAt, endsAt, placeLabel, geometry | null, status }`, public list of published upcoming events by host, staff CRUD with `content:write`, event pins on the live map.

- [ ] **Step 1: Write the failing tests**

Integration: staff creates a published event with geometry; it appears in the public list for its host and never for another tenant; drafts are absent publicly; expired events leave the public list. E2E: creating and publishing an event from `/events` shows it in the agenda and as a pin on `/`.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -w @civitas/content -- test/integration/events.test.ts`
Expected: FAIL - table/routes missing.

- [ ] **Step 3: Implement**

Migration `events` (tenant_id, title, body, category CHECK from the contract list, starts_at, ends_at CHECK ends>starts, place_label, geometry(Point,4326) NULL, status draft/published/archived, timestamps, RLS like notices). Provision PostGIS for content DBs in the init script. Contracts + domain-label vocabulary `eventCategory`. Public route by host (published, `ends_at > now()` order by starts_at). Web: `/events` dual mode (public agenda + management board gated by `content:write`), pins from the public list (no pulse: static event markers; refresh on load/focus/reconnect - recorded limitation).

- [ ] **Step 4: Run the tests**

Run: `npm test -w @civitas/content && npm run e2e -w @civitas/web -- events.spec.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/contracts/src/content.ts apps/content apps/web/src/app/events apps/web/src/components/event-board.tsx apps/web/src/lib/domain-labels.ts apps/web/messages apps/web/e2e/events.spec.ts infra/postgres/init/01-roles-and-databases.sql
git commit -m "Add the municipal events agenda with map pins"
```

---

### Task 5: Alerts and Roads service pages

**Files:**
- Create: `apps/web/src/app/alerts/page.tsx`, `apps/web/src/app/roads/page.tsx`
- Modify: `apps/web/src/lib/navigation.ts`, catalogs (all 53)

- [ ] **Step 1: Write the failing E2E**

```ts
test("alerts and roads pages show only public located records", async ({ page }) => {
  await page.goto("http://riverton.localhost:3000/alerts");
  await expect(page.getByRole("heading", { name: /alerts/i })).toBeVisible();
  await expect(page.getByText(/out_of_service|road_accident/)).toHaveCount(0);
  await page.goto("http://riverton.localhost:3000/roads");
  await expect(page.getByRole("heading", { name: /road/i })).toBeVisible();
});
```

- [ ] **Step 2: Run to verify it fails**
Run: `npm run e2e -w @civitas/web -- live-map.spec.ts` (add these assertions there or a new `services.spec.ts`).
Expected: FAIL - routes missing.

- [ ] **Step 3: Implement**

`/alerts`: public projection as records (reference, category/type label, severity stamp, updated time), rail with authority and counts. `/roads`: same projection filtered to `road_closure`, with place from the pin and times. Navigation gains Alerts and Roads entries for anonymous and members (public-safe by construction). Staff road closures are created from the incident form (Task 6's picker).

- [ ] **Step 4: Run the E2E + web suite**

Run: `npm run e2e -w @civitas/web -- live-map.spec.ts && npm test -w @civitas/web -- src/lib/navigation.test.ts`
Expected: PASS (update the navigation test for the new entries).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/alerts apps/web/src/app/roads apps/web/src/lib/navigation.ts apps/web/messages apps/web/e2e
git commit -m "Add the Alerts and Roads service pages"
```

---

### Task 6: Citizen suggestions (anonymous moderated reports)

**Files:**
- Modify: `apps/operations/src/` (public report endpoint + rate limit), `packages/contracts/src/incidents.ts` (`reportCategory` vocabulary, public report request)
- Create: `apps/web/src/app/suggest/page.tsx`, `apps/web/src/components/suggestion-form.tsx`
- Modify: `apps/web/src/components/operational-feed.tsx` (source/category labels + point picker for staff create), catalogs (all 53)
- Test: `apps/operations/test/integration/public-reports.test.ts`, `apps/web/e2e/suggest.spec.ts`

**Interfaces:**
- Produces: `POST /public/reports` (host-resolved, rate-limited, honeypot) `{ category, text?, geometry } -> 201 { reference }`; staff incidents show `source`/`reportCategory` labels and a map point picker in create/edit.

- [ ] **Step 1: Write the failing tests**

Integration: valid anonymous report creates a staff-invisible-until-accept incident (`source=public_report`, severity low, type other, synthesized title); unknown host 404; burst beyond the limit is 429 before any insert (assert no extra rows); honeypot filled is silently dropped with 201 and no row. E2E: in `pt-PT`, click the suggest map, choose a category, submit; assert confirmation and that the API still stores canonical values.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test -w @civitas/operations -- test/integration/public-reports.test.ts`
Expected: FAIL - endpoint missing.

- [ ] **Step 3: Implement**

Operations: public route resolves tenant by host (content pattern), validates with the contract, per tenant+IP Redis token bucket (fail-closed limit, fail-open on Redis outage documented), honeypot silent drop, inserts with `SYSTEM_ACTOR_ID`-style created_by used by public notices. Web: `/suggest` map-click form (category labels via domain-labels, canonical values submitted); staff incident create/edit gains the point picker and shows source/category with labels.

- [ ] **Step 4: Run the tests**

Run: `npm test -w @civitas/operations -- test/integration/public-reports.test.ts && npm run e2e -w @civitas/web -- suggest.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/contracts/src/incidents.ts apps/operations apps/web/src/app/suggest apps/web/src/components/suggestion-form.tsx apps/web/src/components/operational-feed.tsx apps/web/messages apps/web/e2e/suggest.spec.ts
git commit -m "Let citizens report problems by clicking the map"
```

---

### Task 7: Municipal services directory

**Files:**
- Create: `apps/web/src/app/services/page.tsx`, `apps/web/src/app/services/[slug]/page.tsx`, `apps/web/src/lib/municipal-services.ts`
- Modify: `apps/web/src/lib/navigation.ts`, catalogs (all 53), `docs/roadmap/municipal-platform-roadmap.md` status column for shipped items

**Interfaces:**
- Produces: a data-driven directory from the ported Antigravity taxonomy: each secretariat maps to its Civic Record page (`/alerts`, `/roads`, `/events`, `/suggest`, `/support-points`, `/map`, `/territorial`, `/risks`, `/documents`, `/settings`) or, where no module exists yet, an honest informational ficha (what the service is, how the citizen reaches the municipality today) with no invented contacts, fees or live data.

- [ ] **Step 1: Write the failing E2E**

```ts
test("the services directory lists one page per secretariat", async ({ page }) => {
  await page.goto("http://riverton.localhost:3000/services");
  await expect(page.getByRole("heading", { name: /services/i })).toBeVisible();
  await page.getByRole("link", { name: /civil protection/i }).click();
  await expect(page).toHaveURL(/\/alerts/);
});
```

- [ ] **Step 2: Run to verify it fails**
Run: `npm run e2e -w @civitas/web -- live-map.spec.ts`
Expected: FAIL - `/services` missing.

- [ ] **Step 3: Implement**

`municipal-services.ts`: the ported taxonomy (slug, label keys, target route or ficha copy keys, pulse category) typed exhaustively. `/services` index groups by secretariat; `[slug]` renders the target page link or the ficha. All copy through catalogs (en-GB first, then the 52).

- [ ] **Step 4: Run the E2E + parity**

Run: `npm run e2e -w @civitas/web -- live-map.spec.ts && npm test -w @civitas/web -- src/lib/messages.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/services apps/web/src/lib/municipal-services.ts apps/web/src/lib/navigation.ts apps/web/messages docs/roadmap/municipal-platform-roadmap.md apps/web/e2e/live-map.spec.ts
git commit -m "Add the municipal services directory"
```

---

### Task 8: Documentation, gates and delivery

**Files:**
- Modify: `DESIGN.md`, `docs/architecture/design-tokens.md`, `docs/architecture/tenant-branding.md`, `docs/operations/testing.md`, `README.md`

- [ ] **Step 1: Update DESIGN.md**

Add: live-map behaviour per edition, pulse rules and reduced motion, the public projection and visibility rule, anonymous report flow and limits, events model, services directory, and the recorded limitations (events refresh without hints, no road line geometry, no hard delete for rejected reports).

- [ ] **Step 2: Run every gate**

```bash
npm ci
npm run typecheck
npm run lint
npm test
NODE_ENV=production npm run build
npm run e2e -w @civitas/web
node /home/puma/Transferências/Civitas-Workspace/Scripts/check-project-terms.mjs
```

Expected: all green with real infrastructure. Report actuals; reruns are reruns.

- [ ] **Step 3: Inspect the diff, open the PR, report**

`git diff --stat origin/main..HEAD` (note: based on the domain-localization stack) and `git status`; open the PR against `main` (or against the domain-localization branch if it is still open) and do not merge.
