# Open311 Formalization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn anonymous citizen reports into a formal 311 service: tracking code per report, public anonymized timeline, response SLA due date, and spatial deduplication into the existing open incident.

**Architecture:** Operations service gains three nullable columns (`tracking_code`, `also_seen_count`, `sla_due_at`) via migration `006_open311.sql`; `createPublicReport` generates the code, sets the SLA clock, and merges duplicates (same category, ≤100 m, ≤30 days, public-origin, non-resolved) by incrementing a counter; a new host-resolved `GET /public/incidents/track` derives the sanitized timeline from `incident_history`. Web shows the code on `/suggest` success, adds a public `/track` page, and badges SLA/count on the staff board.

**Tech Stack:** TypeScript, Fastify, PostgreSQL/PostGIS (`ST_DWithin`), Redis-backed quota limiter (existing pattern), Next.js, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-open311-tracking-design.md`

## Global Constraints

- Unaccepted reports stay staff-only on every public surface except the tracking lookup, which reveals only category/status/timestamps/count/SLA to whoever holds the high-entropy code.
- Tracking projection never includes geometry, title, description, location text, or actor ids. Unknown/malformed codes answer one generic 404.
- Dedupe targets are public-origin incidents only (`tracking_code IS NOT NULL`), same category, non-resolved, ≤100 m, ≤30 days; merge increments `also_seen_count` without bumping optimistic `version`, discards merged free text, emits `operations.incident.updated` (`changedFields: ["alsoSeen"]`), no `created` event.
- Honeypot submissions return a format-valid fake tracking code with `merged: false`, write nothing, consume no quota, never dedupe.
- Forward-only: no backfill. Pre-existing incidents keep null code/SLA and stay untrackable.
- Tenant identity from host (public) or principal (staff) only; tracking codes are tenant-scoped (unique `(tenant_id, tracking_code)`).
- All new copy in the 53 catalogs (en-GB source, pt-PT hand-written, 51 machine drafts); parity green. English identifiers/comments; no restricted legacy identifiers.
- Timeline derivation: first occurrence per target status from `incident_history` (`occurred_at`); missing steps omitted; `resolvedAt` is the first resolution.

## Review Focus

- A citizen tracking an unaccepted report must learn only that it exists and is waiting — never its pin, text, or who handled it; a wrong-tenant code must 404 identically to a nonexistent one (Task 3).
- Two nearby same-category reports must collapse to one incident and one shared code with count 2 visible to staff; a nearby staff-created incident must never absorb a citizen report (Task 2).
- A bot filling the honeypot must receive a plausible fake code yet create nothing and increment nothing (Task 2).
- An overdue `reported` incident must be obvious on the staff board (due date + badge) without any server-side flag clients could disagree with (Task 4).
- A `reported → resolved` direct jump must render a two-step timeline (submitted, resolved) with no phantom accepted step (Task 3).

---

## File map

- Create: `apps/operations/migrations/006_open311.sql`
- Modify: `packages/contracts/src/incidents.ts` (incident fields, report response, tracking schemas), `apps/operations/src/incidents.ts` (code gen/normalize, dedupe, SLA, tracking projection), `apps/operations/src/routes/public.ts` (track endpoint), `apps/operations/src/config.ts` (SLA hours + track rate limit env), `apps/operations/src/app.ts` (rate-limit wiring if needed), `.env.example`
- Create: `apps/web/src/app/track/page.tsx`, web tracking lib helpers if needed
- Modify: `apps/web/src/app/suggest/page.tsx` (success state), staff incident surfaces under `apps/web/src/app/incidents/` (+ board components), web catalogs, `apps/web/src/lib/*` incident types passthrough
- Test: `apps/operations/test/integration/public-reports.test.ts` (extend), new `apps/operations/test/integration/tracking.test.ts`, contracts tests, web unit parity, `apps/web/e2e/suggest.spec.ts` (extend)

### Task 1: Migration, contracts, tracking-code helpers

**Files:**
- Create: `apps/operations/migrations/006_open311.sql`
- Modify: `packages/contracts/src/incidents.ts`, `apps/operations/src/incidents.ts` (helpers + row mapping only)
- Test: `packages/contracts/test/incidents.test.ts` (or the existing incidents contract test file), `apps/operations/test/unit/` tracking-code unit test if a unit folder exists (else integration file from Task 2)

**Interfaces:**
- Migration adds: `incidents.tracking_code text`, `incidents.also_seen_count integer NOT NULL DEFAULT 0 CHECK (>= 0)`, `incidents.sla_due_at timestamptz`; partial unique index `incidents_tenant_tracking_code_idx ON incidents (tenant_id, tracking_code) WHERE tracking_code IS NOT NULL`. No backfill.
- Produces: `trackingCode: z.string().nullable()`, `alsoSeenCount: z.number().int().min(0)`, `slaDueAt: z.string().nullable()` on `incidentSchema`; `publicReportResponseSchema` gains `trackingCode: z.string()`, `merged: z.boolean()`; new `publicIncidentTrackingSchema {category, status, submittedAt, acceptedAt nullable, resolvedAt nullable, alsoSeenCount, slaDueAt nullable, timeline: [{status, at}]}` and `publicIncidentTrackingResponseSchema` wrapper if the API wraps (follow the pins response pattern); `generateTrackingCode(): string` (≥64-bit entropy, grouped readable format — e.g. 3 groups of 4 base32 chars from `crypto.randomBytes`); `normalizeTrackingCode(input: string): string` (trim, uppercase, strip separators).
- Row mapping (`mapIncident`) surfaces the three new fields; staff-created incidents map null/0/null.

- [x] **Step 1: Failing tests** — contracts: incident schema parses new fields and rejects negative count; report response requires code+merged; tracking schema shape. Unit: generated codes match the pinned format/entropy source, normalization equates case/separator variants, two generations differ.
- [x] **Step 2: Run to verify failure.**
- [x] **Step 3: Implement** migration + schemas + helpers + mapping. No behaviour change in `createPublicReport` yet (code/SLA land in Task 2; keep existing public-reports suite green by generating the code field as nullable until then — or land response fields in Task 2; either way the suite passes at this commit).
- [x] **Step 4: Run** contracts + operations suites; typecheck; lint.
- [x] **Step 5: Commit.**

### Task 2: Report path — code, SLA clock, deduplication, honeypot fiction

**Files:**
- Modify: `apps/operations/src/incidents.ts` (`createPublicReport`), `apps/operations/src/config.ts`, `apps/operations/src/routes/public.ts` (response passthrough only if needed), `.env.example`
- Test: `apps/operations/test/integration/public-reports.test.ts` (extend)

**Interfaces:**
- Consumes: Task 1 helpers/schemas.
- Produces: `createPublicReport(pool, tenantId, input, correlationId, options: { slaHours: number })` (exact signature builder's choice, threaded from config `PUBLIC_REPORT_SLA_HOURS` default 72); behaviour: (a) honeypot → existing fake-success path now returning a fresh format-valid fake code, `merged: false`, no writes/quota; (b) dedupe lookup first (nearest same-tenant incident with `tracking_code IS NOT NULL`, same `report_category`, `status <> 'resolved'`, `ST_DWithin(geometry, point, 100)`, `created_at >= now() - 30 days`, `ORDER BY geometry <-> point LIMIT 1`): on hit, `UPDATE also_seen_count = also_seen_count + 1, updated_at = now()` (no version bump), history row NOT added, `operations.incident.updated` event via existing envelope with `changedFields: ["alsoSeen"]`, return `{reference: existing.id, trackingCode: existing.tracking_code, merged: true}`; free text discarded. (c) no hit → insert as today plus `tracking_code = generateTrackingCode()`, `sla_due_at = now() + slaHours`, return `merged: false`.
- Best-effort concurrency: lookup+insert in the existing single transaction; no advisory lock (documented v1 acceptance).

- [x] **Step 1: Failing integration tests** — report returns code+`merged:false` and row has code/SLA ≈ created+72h; second nearby same-category report within 100 m → `merged:true`, same code, one incident, `also_seen_count=1`, exactly one `incident.created` event and one `incident.updated` event in outbox; far (>100 m), different-category, resolved-match, and >30d-old cases each create a new incident; nearby staff-created incident (null code/category) never absorbs (new incident created); honeypot → 200-shaped fake code, zero incidents, zero count change; rate limits unchanged.
- [x] **Step 2: Run to verify failure.**
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** public-reports + incidents + quota suites; typecheck; lint.
- [x] **Step 5: Commit.**

### Task 3: Tracking endpoint and sanitized timeline projection

**Files:**
- Modify: `apps/operations/src/incidents.ts` (`getPublicTracking(pool, tenantId, code)`), `apps/operations/src/routes/public.ts` (`GET /public/incidents/track`), `apps/operations/src/config.ts` (`PUBLIC_TRACK_RATE_LIMIT_PER_MINUTE` default 30), `apps/operations/src/app.ts` (limiter wiring following the reports pattern)
- Test: `apps/operations/test/integration/tracking.test.ts` (create)

**Interfaces:**
- Consumes: Task 1 schemas + `normalizeTrackingCode`; history rows ordered by `occurred_at ASC, id ASC`.
- Produces: `getPublicTracking` returning the Task 1 tracking schema: `submittedAt` = first `created` row; `acceptedAt` = first `status_changed` to `active`; `resolvedAt` = first to `resolved`; `timeline` = canonical ordered steps that occurred (submitted from `created`, then accepted/resolved from first occurrences; reopens add nothing); 404 `NotFoundError` for unknown/malformed/foreign codes identically. Route is host-resolved like `/public/reports`, rate-limited per tenant+IP (and tenant-global if the pattern applies) before any DB read, query validated by zod (`code` trimmed, bounded length).
- Projection asserts in tests: response JSON contains none of description/title/geometry/actorUserId/location keys anywhere (deep scan).

- [x] **Step 1: Failing integration tests** — track at each stage (reported: 1-step timeline, slaDueAt set; after staff accept: accepted step + timestamp; after resolve: resolved step); direct reported→resolved yields 2-step timeline; unknown code 404; staff-created incident id-as-code 404; other tenant's code 404; over-limit → 429; response deep-scan finds no forbidden keys.
- [x] **Step 2: Run to verify failure.**
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** tracking + public-reports + incidents suites; typecheck; lint.
- [x] **Step 5: Commit.**

### Task 4: Web — suggest success code, /track page, staff SLA/count surfacing

**Files:**
- Modify: `apps/web/src/app/suggest/page.tsx`, staff incident surfaces (`apps/web/src/app/incidents/**` + board components found by following the incident list/detail), `apps/web/src/lib/*` (incident API types passthrough), all 53 catalogs
- Create: `apps/web/src/app/track/page.tsx`
- Test: web unit suite (parity + any lib helpers), `apps/web/e2e/suggest.spec.ts` (extend in Task 5)

**Interfaces:**
- Consumes: Task 2 report response (`trackingCode`, `merged`), Task 3 tracking response, Task 1 staff incident fields.
- Produces: suggest success state showing the code prominently (copyable, `dir="ltr"`), merged-explanation copy when `merged`, link to `/track?code=…`; `/track` page: code form + `?code=` prefill, renders category label, status stepper (submitted/accepted/resolved with dates, missing steps omitted), also-reported count, SLA due date while `reported`; generic not-found state for 404. Staff list/detail: tracking code (when present), `alsoSeenCount` (`+N` also reported), SLA due date + overdue badge when `status==='reported' && slaDueAt < now` (client-computed).
- New catalog keys under the existing incidents/suggest namespaces (builder follows neighbouring naming); en-GB + hand-written pt-PT + 51 machine, parity green.

- [x] **Step 1: Failing tests** — web unit: track-page code parsing/prefill helper if extracted; parity fails until catalogs complete. (Component behaviour pinned by Task 5 E2E.)
- [x] **Step 2: Run to verify failure.**
- [x] **Step 3: Implement** pages/staff surfacing + catalogs.
- [x] **Step 4: Run** web unit + parity, typecheck, lint, web production build.
- [x] **Step 5: Commit.**

### Task 5: E2E coverage for the 311 loop

**Files:**
- Modify: `apps/web/e2e/suggest.spec.ts`
- Test: the same file (no production changes expected)

**Interfaces:**
- Pins: full journey submit → code displayed → `/track` shows submitted state → staff accepts (existing staff flow helpers) → `/track` shows accepted; duplicate nearby submission → merged message + same code on `/track` with count 2; unknown code → not-found state; staff board shows SLA date/overdue badge for an aged reported incident (seeded via API with backdated `sla_due_at` through direct DB/API means the spec already uses, or created-clock manipulation available to the harness).

- [x] **Step 1: Write the failing E2E flows** (keep existing suggest tests untouched).
- [x] **Step 2: Run to verify failure** (stack per phase rules: infra up, services with raised quota env).
- [x] **Step 3: Fix only real defects exposed;** otherwise no production changes.
- [x] **Step 4: Run** suggest spec + participation spec regression; report actuals.
- [x] **Step 5: Commit.**

### Task 6: Documentation and final gates

**Files:**
- Modify: `docs/roadmap/municipal-platform-roadmap.md` (Domínio 2 rows 61–64 statuses earned by this phase), `docs/architecture/participation.md` only if it cross-references reports (else skip), `docs/operations/testing.md` (tracking/dedupe test coverage), `README.md` only if it enumerates operations env (check first), `.env.example` (already T2)
- Test: full gates

**Interfaces:** Docs state the contract honestly: codes are possession proofs (anyone with the code sees status), dedupe is best-effort with manual staff handling, merged text is discarded, SLA is a single deployment-wide acceptance target with no breach notifications yet, pre-existing reports have no code.

- [x] **Step 1: Update docs** (commit separately from fixes).
- [x] **Step 2: Run every gate**: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `NODE_ENV=production npm run build`, focused Playwright (`suggest`, `participation`, `participation-staff`, `assemblies`) + full web E2E if environment allows, terminology checker from workspace root, fresh-database migration run for operations (006 included) + existing-volume `npm run db:migrate` idempotence.
- [x] **Step 3: Fix regressions** at root cause; inspect final diff vs `feat/roadmap-expansion` for unrelated files/secrets/artifacts.
- [x] **Step 4: Commit and report** (do not merge; do not open PR — controller does final review, push and PR).

---
