# Open311 formalization: tracking, SLA and deduplication

## Intent

Anonymous citizen reports already work (`/suggest` → staff-only incident
until accepted). What is missing for a real 311 service is the citizen
loop: a tracking code that proves "my report exists and is moving", a
public anonymized timeline, a response deadline the municipality is
accountable to, and deduplication so fifty citizens reporting the same
pothole create one incident with a visible count — not fifty incidents.

## Goals

- Every anonymous report returns a tracking code; anyone holding it can
  open a public, anonymized timeline (submitted → accepted → resolved)
  with timestamps, category and the "also reported by N" count.
- Every public report carries a response SLA deadline (acceptance target)
  visible to staff, with overdue reports surfacing in the operational
  board.
- Spatially/semantically duplicate reports merge into the existing open
  incident and return its tracking code, incrementing its count.

## Non-goals

- Photos/attachments on reports (follow-up; needs the documents flow and
  EXIF stripping design).
- Citizen accounts or notifications (anonymous submitters have no contact
  channel; the tracking code is the possession proof, like a receipt).
- SLA breach alerts/notifications and per-category or per-tenant SLA
  policies (single deployment-wide default in v1).
- Auto-assignment to work teams (work-orders phase).

## Anti-goals

- The tracking endpoint must never reveal reporter data, exact geometry
  of unaccepted reports, free text, or staff actor identities.
- Tracking codes must not be enumerable: high-entropy codes plus
  per-IP/tenant rate limiting; unknown and malformed codes answer the
  same generic 404.
- Deduplication must never silently swallow a distinct incident: it only
  merges same-category, non-resolved, nearby, recent **public-origin**
  incidents, increments a visible counter, and discards the merged free
  text (staff handle any wrong merge manually v1).

## Current state

- `createPublicReport` (operations): anonymous, honeypot-dropped,
  rate-limited per tenant+IP and tenant-wide, inserts a `reported`
  incident, history row, `operations.incident.created` outbox event,
  returns `{ reference: incident.id }`.
- Statuses: `reported → active → resolved`. `incident_history` records
  `created`/`status_changed` with `to_status` and timestamps.
- Public pins expose accepted incidents (geometry, type, severity,
  status) — never unaccepted reports, never title/description/category.

## Approaches considered

- **A — Tracking code on the incident + derived timeline (chosen).**
  New `tracking_code` column generated at public-report creation;
  timeline derived server-side from `incident_history`. No new tables,
  no historian service; history already exists.
- **B — Separate tracking registry table.** Duplicates incident state,
  needs sync on every transition. Rejected: complexity without benefit.
- **C — Track by incident UUID.** Works today (the response already
  returns it) but conflates internal id with a citizen-facing credential
  and is unfriendly to type/speak. Rejected as the primary mechanism;
  the UUID stays internal/staff.

## Decisions (owner-confirmed)

- Next phase = formal 311 (tracking, SLA, deduplication) from the
  roadmap's Fase 2, ahead of unified search and the transparency portal.
- Photos, citizen accounts, and SLA notifications are follow-ups, not
  part of this phase.

## Design

### Tracking code

- Column `incidents.tracking_code text` (nullable; set for public
  reports, null for staff-created), `UNIQUE (tenant_id, tracking_code)`
  partial index where not null. Format: grouped, case-insensitive,
  ≥ 64-bit entropy from `crypto.randomBytes` (builder pins the exact
  format; lookup normalizes case and strips separators).
- `PublicReportResponse` gains `trackingCode: string` and
  `merged: boolean` (additive; `reference` kept for compatibility).
- Forward-only: pre-existing incidents keep `tracking_code = null` and
  `sla_due_at = null` (they never issued a citizen-facing code, and the
  pre-production backlog gets no retroactive SLA clock). No backfill.
- Honeypot submissions keep the success-shaped fiction: the response
  carries a fresh, format-valid fake code with `merged: false`, consumes
  no quota and writes nothing — the fake code simply 404s at `/track`,
  indistinguishable from a real unknown code.

### Tracking endpoint and projection

- `GET /public/incidents/track?code=…` in the operations public routes:
  host-resolved tenant (fail-closed like other public routes), per-IP +
  per-tenant rate limit (new env
  `PUBLIC_TRACK_RATE_LIMIT_PER_MINUTE`, default 30; reuse the existing
  limiter pattern).
- Response `PublicIncidentTracking`: `{ category, status, submittedAt,
  acceptedAt | null, resolvedAt | null, alsoSeenCount, slaDueAt | null,
  timeline: { status, at }[] }`. Timestamps derive from
  `incident_history` as the **first** occurrence of each target status
  (`created` → submitted; first `status_changed` to `active` →
  accepted; first to `resolved` → resolved, even after reopens). The
  timeline lists only the canonical steps that occurred, in order —
  a `reported → resolved` jump omits the accepted step rather than
  showing it undated. No geometry, title,
  description, location text, or actor ids — ever.
- Unknown/malformed code → generic 404, identical shape.

### SLA due date

- Column `incidents.sla_due_at timestamptz` (nullable). Public reports
  set it at creation to `now() + PUBLIC_REPORT_SLA_HOURS` (env, default
  72). Staff-created incidents keep null (no SLA clock starts before a
  citizen report exists).
- Staff projections expose `slaDueAt`; the web board shows the deadline
  and an overdue badge when `status = 'reported'` and the deadline
  passed (computed client-side from the timestamp — no server flag).

### Deduplication

- At report insert, before creating a row: find the nearest same-tenant,
  same-category, non-`resolved` incident **with a tracking code**
  (public-origin only — staff-created incidents have no citizen category
  and are never merge targets v1) within 100 m
  (`ST_DWithin` on the geometry) created in the last 30 days.
  Constants named in code; no env in v1. The lookup-then-insert runs in
  one transaction but is best-effort: two simultaneous nearby reports
  may both miss and create separate incidents with separate valid codes
  (accepted v1; staff close the duplicate).
- On match: increment `also_seen_count` (new column, default 0, check
  ≥ 0) on the existing incident without bumping its optimistic
  `version`; the merged submission's free text is discarded (the count
  is the evidence). Emit `operations.incident.updated` with
  `changedFields: ["alsoSeen"]` through the existing envelope helper,
  and return the existing incident's `trackingCode` with
  `merged: true`. No new incident, no `created` event.

### Web surfaces

- `/suggest` success state shows the tracking code (large, copyable)
  and explains the timeline; when `merged` is true it says the report
  was added to an existing one.
- New public `/track` page: code entry form (and `?code=` deep link),
  renders the anonymized timeline (category, status steps with dates,
  also-reported count, SLA due date when still reported). No map pin
  for unaccepted reports.
- Staff incident list/detail: tracking code (when present),
  also-reported count, SLA due/overdue badge.
- All new copy in the 53 catalogs (en-GB source, pt-PT hand-written, 51
  machine drafts).

### Contracts

- `incidentSchema` (staff) gains nullable `trackingCode`,
  `alsoSeenCount`, `slaDueAt`.
- `publicReportResponseSchema` gains `trackingCode`, `merged`.
- New `publicIncidentTrackingSchema` (+ response wrapper) in
  `packages/contracts/src/incidents.ts`; domain labels unchanged
  (existing incident status/category vocabularies reused).

## Constraints

- Tenant from host (public) or principal (staff) only; tracking lookup
  never crosses tenants (code scoped by tenant unique index + RLS).
- Existing visibility invariant untouched: unaccepted reports stay
  staff-only on the map; tracking reveals status/timestamps/category
  only to whoever holds the code.
- No new realtime topics; the existing incident events carry the staff
  hints (dedupe reuses `incident.updated`).
- Canonical statuses/categories unchanged; presentation via catalogs.

## Verification

- Unit: code generation entropy/format + normalization; tracking
  projection derivation from history rows.
- Integration: report returns code; track happy path per status stage
  (reported → active → resolved) with sanitized projection (assert no
  description/geometry/actor fields); unknown code 404; rate limit 429;
  dedupe merges nearby same-category public-origin reports (count++,
  same code, one incident, one updated event, no created event) and
  does not merge far/different category/resolved/too-old reports or
  staff-created incidents; honeypot returns a format-valid fake code
  with no writes and no count change; SLA due set on public reports,
  null on staff-created; cross-tenant code lookup 404; pre-existing
  null-code incidents stay untrackable.
- E2E: `/suggest` → code shown → `/track` timeline renders; duplicate
  submission shows merged state; staff board shows count + SLA badge.

## What is left to the builder

- Exact tracking-code format and normalization rules.
- Dedupe query shape (index use) and constant placement.
- Rate-limit wiring against the existing limiter pattern.
- Staff board placement of the new fields and the `/track` page layout
  within the Civic Record system.
