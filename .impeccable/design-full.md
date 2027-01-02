# Civitas Design System: the Civic Record

The Civic Record is Civitas' visual identity: a municipal record that reads
like an official edition, works like an operations console, and stays legible
in every supported script. This document describes what shipped. The code is
the source of truth; where this document and the code disagree, the code is
right and this document is the bug.

- Tokens: `apps/web/src/app/globals.css`
- Components: `apps/web/src/components/civic/`
- Tenant tokens: `apps/web/src/lib/branding.ts`
- Map colour mirror: `apps/web/src/lib/palette.ts`

## Philosophy

1. **One record, two editions.** The public portal and the staff workspace are
   the same publication: same shell, same tokens, same components. They differ
   in audience, data and density, not in identity.
2. **The record, not the dashboard.** Information is composed as ruled
   registers, stamped states, bylines and a margin rail. There are no nested
   card grids and no decorative gradients; a record inside a record becomes a
   section with a rule, not another box.
3. **The rail carries context.** The Margin Rail is the signature element and
   must always carry real page data: reference, state, authority, edition date,
   viewport, counts. A page without meaningful metadata omits the rail instead
   of filling it with decoration.
4. **Meaning never depends on hue.** Every status is a stamp with text and a
   tone. Colour reinforces the word; it never replaces it.
5. **Accessible in every script.** Semantic HTML, keyboard operation, visible
   focus, 44 px targets, logical layout for right-to-left, and font stacks that
   keep Arabic, Hebrew, Devanagari, Thai and the other supported scripts
   readable.
6. **Tenant identity is a boundary, not a theme engine.** A tenant can choose
   an accent, a surface tint, a font key and a logo. Nothing else. Severity,
   state and the paper itself belong to Civitas.

## Visual direction

The identity is a civic journal, not a newspaper pastiche and not a command
centre costume.

- **Warm paper, black ink, one seal.** The page is `#f6f1e6` paper with
  `#1a1713` ink and a single civic accent (`#7a2530` by default). The accent is
  the seal: it paints the top band, the eyebrow, focus rings, selection and
  primary buttons. It is not a decorative gradient.
- **The seal band.** Every page opens with an 8 px accent band over a 2 px ink
  rule, drawn by the `body` background. The masthead closes with a 4 px double
  ink rule. Together they frame the page like a masthead.
- **Display and text.** Headings use the serif display face; running text uses
  the tenant's UI face, Hyperlegible by default. The pairing is the whole
  type system: one voice for the record, one for reading.
- **Stamps, not pills.** States are uppercase, letter-spaced, boxed stamps.
  Severity keeps its own badge vocabulary. Rounded SaaS chips are avoided.
- **Soft modern surfaces.** `--radius` is 12 px (`--radius-lg` 18 px on cards)
  with layered soft shadows (`--shadow-sm/md/lg` via `--shadow`). Cards are
  paper; elevation deepens on hover, never as decoration on every element.
  A dark scheme derives from the tenant surface under
  `prefers-color-scheme: dark`, keeping the accent hue.
- **Ruled registers.** Lists of records are ruled rows (`border-block-end`)
  with a title, a stamp, metadata and actions, not floating tiles.

## Tokens

All values below are declared in `:root` in
`apps/web/src/app/globals.css`. `--brand-*` values are the Civitas fallbacks;
a resolved tenant overrides the four brand properties on `<html>` per request.

### Tenant brand tokens

| Token | Fallback value | Feeds |
|---|---|---|
| `--brand-accent` | `#7a2530` | `--accent`, `--accent-hover`, seal band, focus outline, caret, eyebrow, selection |
| `--brand-surface` | `#f6f1e6` | `--bg`, `--row-alt` |
| `--brand-accent-ink` | `#ffffff` | `--accent-ink`, button label, selection |
| `--brand-font` | `var(--font-brand-hyperlegible)` | `--font-ui` |

Only these four properties are emitted for a tenant (`brandingStyle` in
`apps/web/src/lib/branding.ts`); tenant CSS is never injected.

### Colour and surface

| Token | Value | Role |
|---|---|---|
| `--bg` | `var(--brand-surface, #f6f1e6)` | Page paper |
| `--surface` | `#fffdf7` | Cards, tables, fields |
| `--row-alt` | `color-mix(in srgb, var(--brand-surface, #f6f1e6) 55%, #ffffff)` | Alternating rows, badges, timelines |
| `--surface-sunken` | `color-mix(in srgb, var(--surface) 70%, var(--bg))` | Empty states |
| `--ink` | `#1a1713` | Body text, rules |
| `--ink-soft` | `#3d372f` | Secondary text, nav |
| `--muted` | `#635a4d` | Metadata, captions |
| `--line` | `#d9cdb2` | Hairlines |
| `--line-strong` | `#b3a27f` | Borders, strong rules |
| `--accent` | `var(--brand-accent, #7a2530)` | The seal |
| `--accent-ink` | `var(--brand-accent-ink, #ffffff)` | Text on the seal |
| `--accent-hover` | `color-mix(in srgb, var(--brand-accent, #7a2530) 82%, #000000)` | Button hover |
| `--annotation` | `#35506b` | Links and territorial annotation |

### State and severity

State backgrounds are Civitas-owned; tenant branding never reaches them.

| Token | Value | Role |
|---|---|---|
| `--danger` | `#9e1b14` | Error and critical state |
| `--danger-bg` | `#fbeae6` | Error surface |
| `--warn` | `#8a5a00` | Warning state |
| `--warn-bg` | `#fdf3dd` | Warning surface |
| `--ok` | `#2f6b3a` | Success state |
| `--ok-bg` | `#eaf3e6` | Success surface |
| `--severity-low` | `var(--ok)` | Low severity |
| `--severity-medium` | `var(--warn)` | Medium severity |
| `--severity-high` | `#9a4a12` | High severity |
| `--severity-critical` | `var(--danger)` | Critical severity |
| `--severity-info` | `var(--ok)` | Informational |
| `--severity-warning` | `var(--warn)` | Warning |
| `--severity-danger` | `var(--danger)` | Danger |

Status tones resolve to the same Civitas-owned colours as severity; a tone is a
meaning, never a new hue.

| Token | Value |
|---|---|
| `--tone-neutral` | `var(--ink-soft)` |
| `--tone-info` | `var(--severity-info)` |
| `--tone-success` | `var(--ok)` |
| `--tone-warning` | `var(--severity-warning)` |
| `--tone-critical` | `var(--severity-critical)` |

### Scales, rules and shape

| Group | Token | Value |
|---|---|---|
| Spacing | `--space-1` … `--space-8` | `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px` |
| Type | `--text-xs` … `--text-3xl` | `0.75rem`, `0.875rem`, `1.02rem`, `1.2rem`, `1.45rem`, `2rem`, `2.9rem` |
| Measure | `--measure` | `68ch` |
| Rules | `--rule`, `--rule-strong` | `1px solid var(--line)`, `1.5px solid var(--line-strong)` |
| Shape | `--radius`, `--radius-lg` | `12px`, `18px` |
| Shadow | `--shadow` (`--shadow-sm`, `--shadow-lg`) | `0 1px 2px rgb(26 23 19 / 0.05), 0 16px 40px -18px rgb(26 23 19 / 0.28)` |
| Motion | `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` |

## Colors

Warm paper and ink with one tenant accent. Normative tokens (values in the
table above and in `globals.css` `:root`):

- **Tenant-owned**: `--brand-accent`, `--brand-surface`, `--brand-accent-ink`,
  set per request from curated branding and contrast-checked server-side.
  `--bg`, `--row-alt`, `--accent`, `--accent-hover` derive from them; no page
  may introduce a second accent hue.
- **Platform-owned neutrals**: `--surface`, `--ink`, `--ink-soft`, `--muted`,
  `--line`, `--line-strong`, `--surface-sunken`. Text on surfaces must meet
  WCAG 2.2 AA; secondary text is tinted from ink, never plain gray.
- **Severity semantics are Civitas-owned** (branding never reaches them):
  `--severity-*` / `--danger`, `--warn`, `--ok` plus their tinted backgrounds.
  `src/lib/palette.ts` mirrors the hexes for MapLibre; update both together.
- **Dark scheme** (`prefers-color-scheme: dark`): background, surfaces, ink
  and lines derive from the tenant surface darkened toward warm black;
  severity tokens lighten for AA contrast on dark; the accent hue itself is
  unchanged (buttons keep white ink, eyebrows tint toward white).

## Components

Normative surface rules (component inventory lives under Component
architecture below):

- Pages compose civic primitives (`CivicShell`, `CivicSectionHeader`,
  `CivicRecordList`/`Row`, `CivicRecordDetail`, `CivicStatusStamp`,
  `CivicEmptyState`, `CivicMarginRail`) and share tokens; domain boards are
  client components over the same vocabulary and never fetch inside
  primitives.
- Cards are paper on `--surface` with `--radius-lg` and layered shadow;
  a record inside a card is a ruled section, never a nested floating box.
- Actions: `.button` (accent, one per form), `.button-secondary` (surface
  outline), `.button.ghost` (quiet). Every control keeps a visible
  `:focus-visible` ring in the tenant accent and a disabled state.
- Forms: `.form`/`.field` and `.inline-form` label-wrapped controls share
  one input treatment (44px min height, focus ring, tabular numerals where
  numbers align). Degraded states are explicit (`.degraded-note`), never an
  empty list pretending to be authoritative.
- Maps: the live-map stage floats glass panels (header + register) over a
  full-viewport canvas; attribution stays visible outside those panels.
- Motion: transitions use `--ease-out` at 140–200 ms and collapse under
  `prefers-reduced-motion: reduce`.

## Typography and script coverage

`--font-ui` is the tenant's brand stack; `--font-display` is always
`var(--font-brand-source-serif)` at `:root`, so headings keep the serif face
whatever UI face a tenant selects. The settings preview redeclares
`--font-display` from the draft to show the chosen face.

| Stack | Latin face | Fallbacks |
|---|---|---|
| `--font-brand-hyperlegible` | Atkinson Hyperlegible | Bundled Noto Arabic/Hebrew/Devanagari/Thai, `Noto Sans`, `Noto Naskh Arabic`, `Noto Sans CJK SC`, `Noto Sans Armenian`, `Noto Sans Georgian`, system sans |
| `--font-brand-source-serif` | Source Serif 4 | The same scripts with Noto Serif variants, `Georgia`, serif |
| `--font-brand-plex-sans` | IBM Plex Sans | As Hyperlegible |

Fonts are loaded with `next/font` in `apps/web/src/app/layout.tsx` with
`display: "swap"` and `preload: false`, so a face downloads only when text uses
it. Arabic, Hebrew, Devanagari and Thai are bundled. CJK, Armenian and Georgian
fall back to system Noto faces; Greek and Cyrillic are covered by
`Noto Sans`/`Noto Serif`. A bundled CJK face would add megabytes.

Running text is `1.02rem` with `1.55` line height. Headings are serif,
`text-wrap: balance`, `letter-spacing: -0.01em`; `h1` is
`clamp(2rem, 3.4vw, 2.9rem)`, `h2` `1.45rem`, `h3` `1.08rem`. Long prose is
bounded by `--measure` (68ch).

The interface ships 53 catalogs: `en-GB` is the source, `pt-PT` is hand-written,
and the other 51 are machine translations without native review. Treat them as
drafts until a native review is recorded in `apps/web/messages/README.md`.

## Component architecture

Every civic component lives in `apps/web/src/components/civic/` and is a
server component unless noted. They are presentational: they take data and
children, never fetch.

| Component | Responsibility | Consumer |
|---|---|---|
| `CivicShell` | Skip link, masthead and the content grid that every route renders into | `apps/web/src/app/layout.tsx` |
| `CivicMasthead` | Tenant identity, section navigation, mobile menu disclosure, language switcher and sign-out | `CivicShell` |
| `CivicNav` (client) | The session-derived section list, marking the current destination with `aria-current="page"` | `CivicMasthead` (desktop bar and mobile disclosure) |
| `CivicMarginRail` | The labelled `<aside>` of contextual page metadata | 15 routes plus `live-map`, `public-incident-records`, `map-explorer` and `territorial-workspace` |
| `CivicSectionHeader` | Section title, description and actions on one ruled header | 12 routes plus `live-map`, `map-explorer` and `territorial-workspace` |
| `CivicSummaryStrip` | Headline figures as a ruled ledger row | `/workspace` |
| `CivicRecordList` + `CivicRecordRow` | A semantic register of records, one ruled row per record | `/`, `/alerts`, `/roads`, `/risks`, `/services/[slug]`, `/support-points` |
| `CivicRecordDetail` | One record's detail: identity header, then tables, history and actions | `/incidents/[id]`, `territorial-workspace` |
| `CivicStatusStamp` | A textual state stamp carrying a Civic tone | `/`, `/risks`, `/incidents/[id]`, `territorial-workspace` |
| `CivicMetadata` | A labelled description list for key/value metadata | No page composes it yet; exercised by `civic-primitives.test.tsx` |
| `CivicTimeline` | A record's history as an ordered list | `/incidents/[id]`, `territorial-workspace` |
| `CivicDataTable` | A data table that scrolls inside its own labelled region | `territorial-workspace` |
| `CivicEmptyState` | The empty state for a list | `/alerts`, `/roads`, `/risks`, `/support-points` |

`CivicStatusStamp` takes its tone from `statusTone`
(`apps/web/src/lib/civic-status.ts`): `reported` and `assigned` are warning,
`active`, `out_of_service` and `failed` are critical, `resolved`, `available`,
`completed` and `reviewed` are success, `queued` and `processing` are info,
`archived` is neutral, and an unknown value is neutral. Severity is a separate
vocabulary (`.severity-*`) and never appears as a state.

Unit tests render the components to static markup:
`civic-primitives.test.tsx`, `civic-record-list.test.tsx`,
`civic-summary-strip.test.tsx`, `civic-margin-rail.test.tsx` and
`civic-masthead.test.ts`. The domain boards (`risk-board`, `resource-board`,
`notice-board`, `document-board`, `support-point-board`, `team-board`,
`platform-tenant-board`, `incident-assignments`, `incident-status-controls`,
`operational-feed`) are client components that share the same token vocabulary
and CSS conventions; they do not import the civic primitives. The live-map
surfaces add `live-map`, the `public-incident-records` register, and the
`event-board`, `suggestion-form` and `point-picker` boards, which follow the
same vocabulary.

## The published edition and the operational record

Two routes carry the product's two modes. The municipal service pages
(`/services`, `/alerts`, `/roads`, `/events`, `/suggest`) are additive: no
existing URL was removed and no permission changed meaning.

| Surface | Route | Audience | What it shows |
|---|---|---|---|
| Published edition | `/` | Anonymous | Live map and register, lead notice, ruled notice articles, public documents register, support and emergency contacts, edition rail |
| Operational record | `/workspace` | Signed-in member | Summary strip, live map, live operational feed, quick record links, workspace rail |

- `/workspace` redirects an anonymous request to `/login`; `/login` redirects
  an already signed-in visitor to `/workspace`, and the sign-in form navigates
  there on success.
- `/` never renders staff-only controls or incident data. `/notices` and
  `/documents` remain authenticated management boards.
- `/services`, `/alerts`, `/roads`, `/events`, `/suggest`, `/support-points` and
  `/risks` are Read surfaces available anonymously; `/map` and `/documents` are
  reachable anonymously but render a sign-in surface until a session exists.
  `/events` adds its management board for members with `content:write` on the
  same page.
- `/login` is a narrow Read surface with no rail; the masthead keeps identity
  and language but hides the section navigation (`body:has(.login-page)`).

### Navigation contract

`navigationFor(session)` in `apps/web/src/lib/navigation.ts` is the only
navigation model.

- Anonymous: Home (`/`), Services, Alerts, Roads, Support points, Risks, Map,
  Documents, Events, Suggest, Sign in.
- Signed in: Workspace, Services, Territorial, Resources, Risks, Support
  points, Map, Alerts, Roads, Notices, Events, Suggest, Documents, Settings;
  Team and Audit are appended only with `admin:manage`; Platform only when
  `platformAdmin`.

Navigation only hides links a page would reject anyway. Every page keeps its
own authorization guard, so hiding a link is never the security boundary.
Below 1024 px the same list is rendered inside a native `<details>` disclosure
(`.civic-menu`); at 1024 px and above it is the masthead bar. Sign-out is a POST
form in the always-visible utility bar, never inside the disclosure, so a
shared workstation can always end the session.

## The live map

Both editions render the same `LiveMap` composition
(`apps/web/src/components/live-map.tsx`): a MapLibre canvas with HTML markers
and a readable register beside it. The editions differ in the realtime
connection and the surrounding page, not in the pins.

| Edition | Route | Realtime | Page |
|---|---|---|---|
| Published edition | `/` | Anonymous, host-scoped `public-map` hints | Map and register first, then notices, documents, contacts and the edition rail |
| Operational record | `/workspace` | The staff session's `public-map` hints | Summary strip, map, operational feed, quick links and the workspace rail |

- Markers are reconciled against the projection on every refetch: a new pin
  appears, a moved or reclassified pin updates, and a pin the projection no
  longer returns is removed. The map fits the first pins once and keeps the
  user's viewport afterwards; with nothing to fit it opens on the Civitas
  fallback centre.
- Hint messages carry no incident data. Every hint (debounced by 250 ms)
  refetches the authoritative projection, so sanitization lives in one place.
- Event markers refresh on load, window focus and reconnect only; the content
  service has no outbox hints (see Recorded limitations).
- The connection state is text plus a dot: live, connecting or offline. The
  gateway accepts an anonymous connection only for a known host, subscribes it
  to `public-map` only, and counts it against a separate anonymous quota
  (`REALTIME_ANON_MAX_CONNECTIONS_PER_TENANT`, default 200); authenticated
  topics and staff quotas are unchanged.

### The public projection and its visibility rule

`GET /public-incidents` (operations) resolves the tenant from the request host
and fails closed with the same 404 for unknown, suspended or unresolvable
hosts. Each pin carries only `reference` (the incident id), `type`, `severity`,
`status`, `geometry` and `updatedAt` - never a title, description, location
text or report category. The rule is:

> Located incidents that are not resolved, where the incident was created by
> staff **or** its status is `active`.

A staff-created incident is therefore public from creation while located, and
a citizen report becomes public only when staff accept it (`active`);
resolving it removes the pin. The response is capped at 500 pins, ordered by
last update, and carries `cache-control: public, max-age=30`. The web BFF
(`/api/public/pins`) re-validates the payload and drops resolved or
out-of-range pins again before the browser sees it.

### Pulse rules and reduced motion

Pulse is decoration over meaning, never the meaning itself:

- `critical` and `high` severity pins carry the pulse ring; `medium` and `low`
  are static dots. Marker colour always follows severity, and the register
  repeats the severity as a text stamp.
- Event pins are static accent squares: an event is a date, not an emergency.
- `@media (prefers-reduced-motion: reduce)` removes the ring animation
  entirely; the marker stays visible.
- Status is never colour-only: register rows carry the type, severity and
  updated time as text, and the canvas is labelled with the register as its
  accessible alternative.

## Anonymous citizen reports

`/suggest` is the citizen report flow: click the map to place the problem,
choose one of the seven canonical categories (pothole, lighting, waste,
signage, vegetation, obstacle, other), optionally add up to 2000 characters of
detail, and send. The interface translates the labels; the API stores the
canonical English values.

`POST /public/reports` (operations, proxied by `/api/public/reports`) resolves
the tenant from the host and accepts no tenant id and no personal data. The
stored incident is `source = public_report`, `type = other`, `severity = low`,
status `reported`, with a server-generated title (`Public report: <category>`)
and the optional text as the staff-only description. Staff triage it through
the normal incident flow (accept → `active`, resolve) and may correct type,
severity or geometry.

Limits:

- A per tenant+IP token bucket in Redis (`PUBLIC_REPORT_RATE_LIMIT_PER_MINUTE`,
  default 10) is consumed before any database write; burst capacity is about
  ten seconds of budget (minimum five). A rejected burst is a 429 and inserts
  nothing.
- The honeypot field is invisible to people; a filled value receives the same
  201 shape with a fresh reference but writes nothing.
- A Redis outage fails open for anonymous reports, with a warning logged;
  moderation and the database constraints still bound what can be stored.
- The free text is staff-only in this phase; the public projection never
  carries it.

## Events agenda

Events live in the content service (`events`, PostGIS point geometry, RLS like
notices): title, body, category (culture, sport, market, meeting, festival,
other), `startsAt`/`endsAt` with `endsAt > startsAt`, an optional place label,
an optional point, and a draft/published/archived status with a version.
`/events` is dual-mode: everyone reads the public agenda, and members with
`content:write` manage drafts (create, publish, archive) on the same page.

The public list (`GET /public/events`, host-resolved) returns only published
events whose `endsAt` is in the future, ordered by start, capped at 100, with
no workflow state, version or authorship. The live map renders located ones as
static pins, and the register lists them under "Upcoming events".

## Municipal services directory

`/services` is the directory of 14 municipal services, one section per
secretariat, and `/services/[slug]` is the detail page. The taxonomy is fixed
in `apps/web/src/lib/municipal-services.ts`: each service names its pulse
category and either the Civic Record pages that already serve it or an honest
service sheet. A service with no module yet says what it is and how to reach
the municipality today; it never invents contacts, fees, hours or live data.
Every label comes from the catalogs.

## Participatory budgeting and assembly records

Participation follows the same two-edition shape as the rest of the
system: a public, host-resolved surface and a signed-in management
surface, both composed from the civic primitives (`CivicRecordList`,
`CivicRecordRow`, `CivicSectionHeader`, `CivicEmptyState`,
`CivicMarginRail`, `CivicStatusStamp` with the `domain-labels.ts`
vocabulary). No participation-specific styling was added; tenant
branding tokens remain the only tenant styling.

| Surface | Route | Audience | What it shows |
|---|---|---|---|
| Public cycles and proposals | `/participation`, `/participation/[cycle]` | Anonymous | Non-draft cycles, published proposals only, submission form in its window; the voting section reports the server-derived state — sign-in-first when a citizen identity provider is configured (`identityMode: "oidc"`), unavailable when none is, fixture affordance in development |
| Public assembly record | `/assemblies`, `/assemblies/[id]` | Anonymous | Published/completed/archived meetings, agenda, motions and the official aggregate voting record |
| Evaluation board | `/participation/review` | `participation:review` | Staff proposals, assessments and triage; publish actions additionally need `participation:publish` |
| Results board | `/participation/results` | `participation:manage`/`participation:publish` | Compute and publish the allocation snapshot (computed server-side only) |
| Assembly management | `/assemblies/manage`, `/assemblies/[id]/manage` | `assembly:manage` | Meetings, agenda items, motions (`assembly-board`) and aggregate voting records |

Management entries are permission-mirrored in the navigation
(`participationManagementEntries`); they are never the gate — every page
and API route re-checks the permission (see
[permissions-participation.md](docs/architecture/permissions-participation.md)).
Drafts, internal notes, assessor identity and rejected proposals never
render on the public surfaces. Budget amounts render through
`formatCurrency`, which assumes EUR.

## Recorded limitations

- Event pins and agenda rows refresh on load, focus and reconnect; the content
  service has no outbox, so events have no live hint yet.
- Road closures are points (the place), not line geometry; a diversion or
  affected segment is a later phase.
- A rejected citizen report is resolved, not deleted: it stays visible to
  staff to preserve the audit trail. There is no hard delete.
- The report's free text is staff-only; the public projection shows the pin and
  its category, never the text.
- The anonymous report limiter fails open when Redis is unavailable.
- The public projection is capped (500 incident pins, 100 events); a tenant
  with more located records than that would need pagination or clustering.
- Public digital voting is enableable when an operator configures a citizen
  identity provider: the voting section then offers the sign-in-first
  journey and a ballot can be cast after IdP sign-in and an eligibility
  check. Unconfigured deployments stay disabled (unavailable state, no
  ballot can be cast), and the fixture provider is development-only.
  Configuring a provider does not certify the legal validity of any vote;
  that responsibility remains with the operator and their jurisdiction.
- Assembly voting records are official aggregates recorded by staff, never
  a per-member roll-call or a digital vote conducted by the product.
- Ballot receipts older than the configured retention window (default
  90 days) are deleted by the worker retention sweep; ballots and the
  voter registry are retained.

## Margin Rail behaviour per surface

`CivicMarginRail` renders `<aside class="civic-rail" role="complementary"
aria-label="…">` around a `<dl>` of labelled entries, and renders nothing when
the entry list is empty. Entries come from the page's own data; the layout
cannot see page data, so each page renders its own rail as a sibling of
`<main>` inside the shell grid.

| Surface | Rail label | Entries |
|---|---|---|
| `/` | Edition details | Edition date, Issuing authority, References |
| `/workspace` | Workspace | Sections, Incidents at load, Municipality |
| `/incidents/[id]` | Incident record | Reference, Status, Version, Last update, Assigned resources |
| `/map` | Map details | Layer, Viewport, Features in view, Support points |
| `/alerts` | Alert details | Issuing authority, Alerts listed |
| `/roads` | Road closure details | Issuing authority, Road closures listed |
| `/events` | No rail | The agenda and its management board are the page |
| `/suggest` | Citizen report | Issuing authority, Moderation, Personal data |
| `/services` | Service details | Issuing authority, Services listed |
| `/services/[slug]` | Service details | Issuing authority |
| `/territorial` | Assessment record | Sections, Selection, Version, Analysis |
| `/support-points` | Directory details | Listed points, Municipality |
| `/support-points/manage` | Support points | Municipality, Role, Last update |
| `/resources` | Resources | Municipality, Role, Last update |
| `/notices` | Notices | Municipality, Role, Last update |
| `/documents` | Documents | Municipality, Role, Last update |
| `/team` | Team | Municipality, Role, Members |
| `/audit` | Audit log | Role, Records, Last update |
| `/settings` | Settings | Municipality, Role, Visual identity (logo version) |
| `/platform` | Platform administration | Role, platform admin (email), Municipalities |

`/risks`, `/login`, error states and the anonymous sign-in surfaces render no
rail: they have no contextual metadata worth carrying.

Composition:

- At 1024 px and above the shell grid is `minmax(0, 1fr) 260px` when a rail is
  present (`.civic-grid:has(> .civic-rail)`); the rail is sticky at
  `top: var(--space-4)` with a start border.
- Below 1024 px the rail becomes a horizontal metadata strip above the
  content (`order: -1`), with a bottom rule and the shell's inline padding.
- In right-to-left the grid flows right-to-left, so the rail sits on the
  inline-end side without a separate rule.

## Tenant branding boundaries

- A tenant supplies exactly four things: accent colour, surface tint, font key
  and an optional logo with mandatory alt text. `brandingStyle` emits only
  `--brand-accent`, `--brand-surface`, `--brand-accent-ink` and `--brand-font`
  on `<html>`.
- The aliases (`--accent`, `--accent-ink`, `--accent-hover`, `--bg`,
  `--row-alt`, `--font-ui`) are derived at `:root`. Components consume the
  alias, never the brand token directly.
- Civitas owns everything else: paper, ink, lines, severity, state tones,
  spacing, type scale, radius and shadow. A tenant accent cannot redefine
  danger, warning or success.
- The branding preview redeclares the alias block on its own wrapper from the
  draft values. It never writes to `:root`, which would repaint the page.
- MapLibre draws in WebGL and cannot read CSS custom properties, so map
  colours are plain hex values mirrored in `apps/web/src/lib/palette.ts` and
  checked by `palette.test.ts`. The runtime tenant accent is not passed into
  map styles.
- The logo is shown in a fixed 44×44 box with `object-fit: contain`; without a
  logo, or when it fails to load, the Civitas wordmark is shown instead.
- Contrast is enforced before a tenant value is saved; see
  [docs/architecture/tenant-branding.md](docs/architecture/tenant-branding.md)
  and [docs/architecture/accessibility.md](docs/architecture/accessibility.md).

## Responsive principles

The two reference compositions are **1366×900** (desktop) and **390×844**
(mobile). The Playwright default viewport is 1366×900 and the visual matrix
captures both sizes.

- **Content width.** The shell and grid cap at 1160 px. Sign-in and other
  narrow surfaces use `.shell.narrow` at 480 px.
- **1024 px.** Below it the section navigation collapses into the
  `<details>` disclosure and the rail becomes a horizontal strip. Above it the
  navigation is a bar and the rail is a 260 px sticky column.
- **640 px.** The masthead aligns to the start, incident rows and the masthead
  stack vertically, and card padding drops to 20 px.
- **Fluid type.** `h1` is a `clamp()`; prose is bounded by `--measure`; long
  words wrap (`overflow-wrap: anywhere`) in the masthead, record rows and
  metadata.
- **Tables** scroll inside their own region (`.table-scroll`), never the page;
  `CivicDataTable` adds the region role and accessible label.
- **Targets.** Controls are at least 44 px high; the language select is the one
  documented exception at 40 px.
- **No horizontal overflow** is asserted at 390 px in the workspace,
  locale and live-map suites, including German and right-to-left; the visual
  suite captures the same widths as screenshots.

## Accessibility requirements

- **Landmarks.** `<header>` masthead, `<nav>` sections, `<main
  id="main-content" tabIndex={-1}>`, `<aside role="complementary">` rail. The
  first tab stop is the skip link to `#main-content`.
- **Focus.** Global `:focus-visible` is a 3 px `--brand-accent` outline with a
  2 px offset; form fields use a 3 px outline with a 1 px offset and an accent
  border.
- **Contrast.** The three tenant pairs are enforced at 4.5:1, 4.5:1 and 3:1
  before saving; the fixed palette is Civitas-owned. The pairs are not a
  full-page audit.
- **Not colour alone.** Stamps carry their state as text plus tone; severity
  badges carry the severity word; contrast rows carry a textual Pass/Fail.
- **Keyboard.** Native controls, a native disclosure for mobile navigation,
  and a rail that takes focus and hands it on (no trap). The workspace walk is
  asserted in `a11y.spec.ts`.
- **Motion.** Transitions (140–200 ms colour, shadow and menu entry on
  `--ease-out`, plus the button's 1 px hover lift) are removed under
  `prefers-reduced-motion: reduce`, which also stops the live-map pulse ring.
- **Automated scans.** `apps/web/e2e/a11y.spec.ts` runs axe-core
  (`@axe-core/playwright`) against the real stack on `/`, `/login`, the portal
  in Arabic, `/workspace`, `/settings`, `/territorial` and `/platform`, failing
  on serious or critical WCAG 2.x A/AA violations:

  ```bash
  npm run e2e -w @civitas/web -- e2e/a11y.spec.ts
  ```

- Automated scans cover machine-checkable rules only. Focus order, reduced
  motion, touch-target sizing, zoom and screen-reader output still need human
  review.

## Right-to-left implementation

- `<html dir>` is `rtl` when `isRtlLocale(locale)` is true (Arabic, Hebrew and
  Persian) and `lang` carries the negotiated locale code.
- Anything that mirrors uses logical properties: `margin-inline`,
  `padding-inline`, `border-inline-start`, `inset-inline-start`,
  `padding-block`, `margin-block`. There is no separate RTL stylesheet.
- Tables and table captions use `text-align: start`; badges and stamps stay
  inline so they follow the text direction.
- The rail is a grid column on the inline-end side; the skip link is anchored
  with `inset-inline-start`.
- Verified: the Arabic axe scan in `a11y.spec.ts`, the Arabic branding check
  (right-to-left computed direction in header and preview), the Arabic
  `dir="rtl"` check in `locale.spec.ts`, the Arabic portal overflow check at
  390 px in `workspace.spec.ts`, and the committed portal visual captures for
  `ar-AE`, `fa-IR` and `he-IL`.

## Extending the system

### Add a token

1. **Civitas-owned token:** add it to `:root` in `globals.css` with a one-line
   comment, consume it through the alias or directly, and document it here and
   in `docs/architecture/design-tokens.md`.
2. **Token that reaches a MapLibre style:** add it to `palette.ts` and
   `palette.test.ts` in the same change; WebGL cannot read custom properties.
3. **Tenant-editable token:** the four `--brand-*` tokens are a curated
   allowlist, not a mechanism. A new one must be added end to end: the
   contracts schema, type and defaults; the identity mapping plus a database
   `CHECK` constraint in a migration; the `brandingStyle` and `previewStyle`
   property lists; the contrast pairs if it affects readability; unit and
   integration tests for defaults, validation and tenant isolation; and both
   token documents.
4. Run `npm run check` and, for UI changes, the browser suites in
   [Verification](#verification).

### Add a component

1. Put it in `apps/web/src/components/civic/` and name it `civic-*`.
2. Keep it presentational and semantic: it receives data and children, never
   fetches, and keeps text in the 53 catalogs (pass translated strings in).
3. Style it with the existing tokens in `globals.css`; do not add a second
   radius, shadow or a new hue.
4. Add a unit test that renders it to static markup (`civic-primitives.test.tsx`
   is the pattern) and cover the empty case.
5. Add a row to the component table above with its responsibility and a real
   consumer. If no page consumes it yet, say so.

### Add a page

1. Create a new route folder under `apps/web/src/app/`, each with its own
   `page.tsx`. Read the tenant and session server-side (`resolveTenant`,
   `getSession`) and keep the route's own authorization guard; every page
   route exports `dynamic = "force-dynamic"`.
2. Render `<main id="main-content" tabIndex={-1} className="shell">` and, when
   the page has real contextual metadata, return the page's
   `CivicMarginRail` as a sibling inside the same fragment so it lands in the
   shell grid.
3. Compose with the civic primitives: an `edition-head` for the page identity,
   `CivicSectionHeader` per section, `CivicRecordList`/`CivicRecordDetail`,
   `CivicStatusStamp` for states and `CivicEmptyState` for empty lists.
4. Add the navigation entry only if the page is a top-level destination, and
   only gate it through `navigationFor`; the page guard remains authoritative.
5. Add new keys to `en-GB.json` first, then to every other catalog. Placeholder
   names must match; `apps/web/src/lib/messages.test.ts` enforces parity.
6. Add the route to `apps/web/e2e/a11y.spec.ts` when it is a representative
   surface, and to `apps/web/e2e/visual.spec.ts` when it is visually
   representative. Visual baselines are committed for Linux only.

## Verification

| Command | What it proves |
|---|---|
| `npm test -w @civitas/web` | Component and navigation unit tests |
| `npm run e2e -w @civitas/web -- e2e/a11y.spec.ts` | Axe scans and the keyboard walk |
| `npm run e2e -w @civitas/web -- e2e/visual.spec.ts` | The 15-capture visual matrix |
| `npm run e2e -w @civitas/web` | Every browser suite |
| `npm run check` | Typecheck, lint and unit/integration tests |

The browser suites that sign in need the full stack: infrastructure up,
migrations and seed applied, `npm run dev` running, and `SEED_ADMIN_PASSWORD`
set. See [docs/operations/testing.md](docs/operations/testing.md).
