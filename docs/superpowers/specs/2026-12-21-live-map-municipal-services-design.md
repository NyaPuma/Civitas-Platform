# Live map and municipal services

Date: 2026-12-21
Status: draft for approval
Scope: `apps/web`, `apps/operations`, `apps/content`, `apps/realtime`, `apps/worker` (no new service), contracts, migrations, tests, docs.

## Intent

Civitas today is a set of list-and-form boards: the map page shows layers and
support points to staff, incidents have no location, notices are text, and
nothing a citizen sees moves. The product owner wants the opposite centre of
gravity: **the map is always on**, with what's happening right now pulsing on
it - civil protection alerts, road closures, events - and one page per
municipal service instead of everything on one page. Citizens report problems
by clicking the map; staff triage them. Budgets and assembly voting are a
later phase with their own data model.

## Goals

- `/` is a public live-map portal: a full-bleed map of the municipality whose
  active incidents, closures and events pulse by severity, updated over
  WebSocket without reload, with a readable register beside it.
- `/workspace` keeps the full operational map for staff (same pins, richer
  data) plus the operational feed.
- One page per municipal service on both editions: Alerts (civil protection),
  Roads & mobility, Events agenda, Support points, Suggestions, and the
  existing staff boards (incidents, resources, risks, territorial, documents,
  notices, team, audit, settings, platform).
- Citizens can report a problem by clicking the map (`/suggest`): category,
  place, short description; it lands in the staff incident queue as a
  moderated public report.
- Events are first-class dated, placed records managed by staff and published
  on the map and in the agenda.
- Every existing reactions: no URL is removed, no permission changes meaning,
  tenant isolation stays host-derived.

## Non-goals

- Budgets, participatory budgeting and assembly voting (next phase).
- Anonymous accounts, comments, or citizen identity.
- Routing/diversion calculation for road closures.
- Rewriting notices, incidents or the realtime gateway architecture.

## Anti-goals

- A decorative map with no live data under it.
- Pulsing animation that ignores `prefers-reduced-motion` or harms readability.
- Anonymous write access without moderation, rate limiting and an audit trail.
- Sensitive incident detail (descriptions, contacts) on the public projection.

## Constraints

- Tenant identity is resolved server-side from the host; anonymous endpoints
  are tenant-scoped by host and fail closed on unknown hosts.
- The realtime gateway's authenticated topics are unchanged; anonymous access
  is a separate, sanitized `public-map` topic.
- PostGIS geometry is stored in operations (incidents) and content (events);
  MapLibre renders it; no new map provider.
- All interface copy goes through the 53 catalogs; domain labels use the
  centralized label module from the previous phase.
- WCAG 2.2 AA: pulses are decorative, status is always text, reduced motion
  disables animation.

## Approaches and decisions

### Where the live map lives

| Option | Trade-off |
|---|---|
| A. `/` public live map + `/workspace` operational map (chosen) | Citizens see what's happening without an account; staff keep the rich map. Two compositions share one pin data layer. |
| B. Public map only at `/map` | `/` stays editorial; the live map is one click away but not the front door. |
| C. Staff-only live map | Citizens see nothing live; contradicts the product goal. |

**Chosen: A.** One public pin projection drives both maps; staff additionally
subscribe to the authenticated incident topic for full detail.

### How road closures are modelled

| Option | Trade-off |
|---|---|
| A. Incident type `road_closure` with geometry (chosen) | Reuses the incident lifecycle, statuses, assignments and realtime. A closure is an operational occurrence. |
| B. Separate roads table/service | Cleaner domain split, but a second lifecycle, second realtime path and duplicate assignment logic. |

**Chosen: A.** `INCIDENT_TYPES` gains `road_closure`. Geometry is a nullable
PostGIS point for every incident (a closure may later gain a line; a point at
the affected place is honest for this phase). Staff pick the point by clicking
the map in the create/edit flow; the public projection includes it when present.

### How events are modelled

**Chosen: a new `events` table in the content service** (the public-information
bounded context), following the notices pattern: draft/published/archived,
`starts_at`/`ends_at`, place label, nullable point geometry, category
(festival, market, sport, culture, other). Managed from `/events` (the
`/risks` dual-mode pattern: public catalogue for everyone, management board
with `content:write`), published events render as pulsing pins and agenda rows.

### How citizen suggestions enter

**Chosen: anonymous public report → incident with moderation.**
`POST /api/public/reports` (web BFF) validates a small form (citizen category,
optional short text, map point, honeypot field), rate-limits per tenant+IP in
Redis via the operations service's existing limiter pattern, and creates an
incident with `source = "public_report"`, `report_category` set, status
`reported`, severity `low`, type `other`, and a server-generated title
(`Public report: <report_category>`, a canonical stored value; staff see the
localized category label). Citizen categories: pothole, lighting, waste,
signage, vegetation, obstacle, other - presentation labels in the
domain-label module (`reportCategory` vocabulary), stored values canonical.

**Visibility rule (moderation):** a citizen report is staff-only while
`reported`. It becomes public only when staff accept it (`active`); resolving
removes the pin. Staff-created incidents are official and public from creation
when located (including while `reported`). The public projection query is
therefore: located incidents where `source = 'staff'` OR `status = 'active'`,
excluding resolved/archived.
Staff triage reuses the incident flow: accept (`active`), resolve, or correct
type/severity/geometry through an extended `PATCH` limited to those fields
plus the existing status+version. Hard delete is out of scope this phase
(a rejected report is resolved and stays staff-visible only, preserving the
audit trail). The report's free text is stored as the incident description
and is **staff-only in this phase**; the public projection carries category,
severity, type, reference, geometry and updated time - never free text,
never a place string (there is no place field; the pin is the place).

### Realtime for the public map

The existing hint pattern is preserved: notifications carry no payload data,
clients refetch the authoritative projection. Anonymous visitors subscribe to
a new `public-map` topic: the gateway accepts a cookie-less connection only
for that topic, derives the tenant from the connection host (fail closed on
unknown hosts), applies a separate anonymous connection quota (staff quotas
unchanged), and sends only the hint. The client then refetches the public pin
projection endpoint, so sanitization lives in exactly one place - the
operations projection (reference, type, category/severity, status, geometry,
updatedAt; never free text). Pin disappearance (resolved) is signalled by the
same hint. Events have no outbox in the content service, so event pins refresh
on load, reconnect and window focus in this phase (recorded limitation).
Authenticated topics are unchanged.

### Pulse rendering

HTML markers (MapLibre `Marker`) with a CSS ring pulse, capped at the highest
severities (critical/high pulse; lower severities are static dots), disabled
under `prefers-reduced-motion`. Counts stay bounded by the public projection's
active set; staff map uses the same markers layer plus the operational layers.

## Page architecture (one page per service)

Public edition:
- `/` — live map portal: municipal masthead, live map, then the existing
  public notices and public documents sections below the map (nothing
  citizens can read today is removed), support/emergency block, edition rail.
- `/alerts` — civil protection: incidents visible under the public rule
  (staff-created, or citizen reports accepted by staff) as published records
  with severity, category, time; the map pins link here. Unmoderated citizen
  reports never appear.
- `/roads` — road closures and works: incidents of type `road_closure` as
  records with place and times.
- `/events` — agenda: upcoming events (dual-mode management for staff).
- `/suggest` — report a problem: click the map, choose category, short text.
- `/support-points` — unchanged public directory.

Operational edition: `/workspace` (map + feed + summary), and the existing
boards each on their page. Incident create/edit gains the map point picker.

## Phases

1. **Incident geometry**: operations migration (geometry, source,
   report_category), contracts, staff create/edit point picker, tests.
2. **Public map data**: operations public pin projection endpoint; realtime
   `public-map` topic at the gateway; worker outbox keeps driving it.
3. **Live map surfaces**: `/` portal map, `/workspace` map pins, pulse
   markers, register beside the map, reduced-motion behaviour.
4. **Events**: content migration + endpoints, `/events` dual-mode page,
   pins and agenda.
5. **Roads & alerts pages**: `/alerts`, `/roads` from the public projection.
6. **Suggestions**: anonymous report endpoint with rate limiting and
   honeypot, `/suggest` click-to-report page, staff triage affordances.
7. **Services directory**: `/services` index and per-secretariat landing
   pages from the ported taxonomy, presenting existing modules; no invented data.
8. **Browser/a11y/visual coverage**: live updates without reload, pulse
   honouring reduced motion, RTL and 390 px, canonical values after a public
   report, unknown-host failure.
9. **Documentation + gates**: design/tokens/testing docs, `DESIGN.md`
   update, full quality gates.

## Verification

- Unit: public projection sanitization, pulse severity mapping, rate-limit
  bucket logic, label keys for new values.
- Integration: geometry persistence, public endpoint returns only active
  located incidents for the resolved tenant, anonymous report creates a
  moderated incident, rate limit rejects bursts, cross-tenant pins never leak,
  realtime public topic never carries private fields.
- Playwright: a pin appears/disappears live on `/` and `/workspace` without
  reload; a citizen report flows end-to-end (click → submit → staff queue →
  canonical values in API); reduced-motion disables pulse; 390 px and RTL
  (`ar-AE`) with no overflow.
- Manual: both editions at 1366×900 and 390×844, pulsing in a real browser.

## Performance

- Public pins are one tenant-scoped query per request; realtime updates are
  small pin payloads on change only, no polling.
- Marker count is bounded by active located records; pulse animation is CSS
  transform/opacity on ≤ a few dozen nodes.
- Anonymous writes are rate-limited before any database work.

## Municipal services directory (ported from the exploration)

The exploration built a parallel `apps/portal` app with demo data; by owner
decision its pages, pulse taxonomy and roadmap are ported into `apps/web`
and the parallel app is not kept. The taxonomy adopted here:

- Pulse categories: `civil_protection`, `road_closure`, `event`,
  `budget_vote` (later phase), `suggestion`, `environment`.
- Secretariat/service landing pages, one page per service, presenting real
  Civitas data where a module exists and honest service information where it
  does not yet (no invented contacts, fees or live data):
  `protecao-civil` → `/alerts`; `estradas-mobilidade` → `/roads`;
  `eventos-cultura` → `/events`; `sugestoes-311` → `/suggest`;
  `ambiente-residuos` → risks + support points summary;
  `urbanismo-obras` → map layers + territorial entry;
  `acao-social-habitacao`, `educacao-juventude`, `saude-bem-estar`,
  `financas-taxas`, `registo-atendimento`, `seguranca-fiscalizacao`,
  `inovacao-smart-city` → directory fichas (collector roadmap order:
  registry/service desk and finance last).
- The roadmap document (`docs/roadmap/municipal-platform-roadmap.md`) is
  kept as reference; only the capabilities above ship in this phase.

## Base branch

Built stacked on `feat/domain-localization` (PR #11), whose domain-label
module this design reuses. If PR #11 merges first, rebase; if it does not,
this branch's PR targets `main` after it. PostGIS must be provisioned in the
operations and content databases (`CREATE EXTENSION postgis` in the init
script for new volumes, plus a documented one-time provision for existing
volumes, since migrator roles cannot install extensions).

## What is left to the builder

- Exact pulse styling and register density.
- Citizen category list wording (labels) per locale.
- The incident form's point-picking interaction details.
- Whether road closures later gain line geometry (recorded follow-up).
