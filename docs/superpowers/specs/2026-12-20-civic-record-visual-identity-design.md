# Civic Record visual identity

Date: 2026-12-20
Status: draft for approval
Scope: `apps/web` (shell, design system, every route), docs, browser tests. No service, schema or permission changes.

## Intent

The branding, i18n and first visual pass are shipped, but Civitas still reads as a set of pages that share a stylesheet rather than one municipal product. This phase completes the Civic Record identity: one shell, one navigation model, one component language, with the operational workspace and the public portal as two editions of the same record. Every existing route keeps working and every permission boundary stays where it is.

## Goals

- A shared shell (masthead, margin rail, navigation, footer) on every route.
- The Margin Rail as the signature element, carrying real contextual metadata per surface - never decoration.
- A documented component and token system with a spacing scale, type scale and semantic colours.
- Public portal at `/` and operational home at `/workspace`; all other URLs unchanged.
- Every existing page migrated to the shell and composed in its surface's mode.
- Responsive compositions for 390×844 and 1366×900, RTL-correct, WCAG 2.2 AA.
- Automated accessibility scans and deterministic visual regression coverage.
- A root `DESIGN.md` describing what shipped.

## Non-goals

- No backend, database, auth or permission changes.
- No new product modules or data features (no new pagination/filter backend work).
- No replacement of MapLibre, the map components, next-intl or tenant branding.
- No rewrite of the 51 machine-translated catalogs (native review stays a recorded follow-up).

## Anti-goals

- A generic SaaS dashboard, nested card grids, gradient decoration.
- A newspaper pastiche or a command-centre costume.
- A decorative rail or a second navigation system.
- Shrinking the desktop layout onto mobile instead of redesigning the hierarchy.

## Constraints

- Tenant identity is server-resolved; branding tokens are the only tenant styling.
- All interface copy goes through the 53 catalogs (`en-GB` source, parity enforced). New keys are added to `en-GB` first and then machine-translated into the other 52 catalogs by the same batching policy as the earlier phase; native review stays a recorded follow-up.
- Existing behaviour and tests must keep working; changed pages update their tests.
- The app stays production-buildable at every task.
- No new runtime dependency except an accessibility scanner used only in tests.

## Surface modes

- **Operate:** `/workspace`, `/incidents/[id]`, `/map`, `/territorial`, `/resources`, `/risks` (management), `/support-points/manage`, `/notices`, `/documents`, `/team`, `/audit`, `/settings`, `/platform`.
- **Read:** `/` (public portal), `/support-points`, `/risks` (public catalogue), the published-record sections on `/`. `/notices` and `/documents` remain the authenticated management boards.
- **Persuade:** the `/` front page hero only; the rest of the portal is Read.
- **Login:** a narrow Read surface without the rail.

## Approaches and decisions

### Homepage separation

| Option | Trade-off |
|---|---|
| A. Split `/` public, `/workspace` staff | Clear editions, one new route, no removal; login redirect changes. |
| B. Keep mixed `/` with two compositions | No route change, but citizens and staff share one page. |
| C. Role-aware `/` | No new route, but the public front page disappears for staff. |

**Chosen: A.** `/` renders the public portal for everyone (the staff feed moves, nothing is removed). `/workspace` is the authenticated operational home; `/login` redirects there after sign-in. Every other URL is untouched.

### Shell and navigation

**Chosen: one `CivicShell` server component in the root layout** below the existing `AppHeader`, which becomes `CivicMasthead`: identity block, section label, primary navigation, language switcher. One navigation list is derived from the session:
- anonymous: Home, Notices (`/` sections), Documents, Support points, Risks, Map, Sign in;
- signed-in: Workspace, Resources, Risks, Territorial, Support points, Notices, Documents, Map, Team (only with `admin:manage`), Audit (only with `admin:manage`), Settings, Platform (platform admins only).
Authorization is unchanged: navigation only hides links the page would reject anyway, and every page keeps its own guard. Anonymous Documents and Map entries stay because those URLs exist and render sign-in surfaces. Mobile uses a native `<details>` disclosure, no JavaScript.

### Margin rail

One `CivicMarginRail` component, rendered as a semantic `<aside>` labelled per surface, taking a list of labelled entries:
- Operate: section index, record reference (derived from the existing id/number), state stamp, assigned resources where present, updated date, version.
- Read: issuing authority (tenant name), publication date where the API returns one, official reference (derived), classification from severity/category.
Entries come from the page's own data. Missing fields the brief lists (owner/team, document publication date) are recorded as future API work, not invented. A page without meaningful metadata omits the rail rather than filling it with decoration (login, error states).

Composition: the root layout renders the masthead and a grid wrapper; each page returns its own rail as a sibling inside the grid, because layouts cannot see page data. At 1366 the masthead is a full-width top bar and the content/rail grid sits below it; at 390 the rail becomes a horizontal metadata strip above the content.

### Design system

Tokens in `globals.css`, layered on the existing brand/severity system:
- spacing `--space-1..8` (4, 8, 12, 16, 24, 32, 48, 64 px), `--measure` 68ch;
- type `--text-xs..3xl` and weights, one display and one UI family (already loaded);
- semantic additions `--rule`, `--rule-strong`, `--surface-sunken`, `--focus-ring`, `--stamp-*` for status;
- `--radius` 3 px, one shadow token (no new shadows).

Components live in `apps/web/src/components/civic/`, each justified by a real consumer:

| Component | Consumer |
|---|---|
| `CivicShell` | root layout |
| `CivicMasthead` | root layout |
| `CivicMarginRail` | workspace, portal, incident, map, territorial, settings, audit, platform |
| `CivicSectionHeader` | every board and detail page |
| `CivicSummaryStrip` | workspace, portal, platform |
| `CivicRecordList` + `CivicRecordRow` | incidents, resources, notices, documents, audit, platform tenants |
| `CivicRecordDetail` | incident detail and territorial detail (no document detail route exists) |
| `CivicStatusStamp` | record states and severities |
| `CivicMetadata` | rail entries and detail key/values |
| `CivicTimeline` | incident history, audit |
| `CivicDataTable` | territorial overlaps, branding preview, platform |
| `CivicEmptyState` | every list |

Not built, because nothing needs them yet: `CivicPagination` and `CivicFilterBar` (no paginated or filterable UI exists without backend work; the audit `nextCursor` remains a recorded follow-up).

### Page compositions

- `/` Public portal: masthead, a lead notice as the edition's front article, the notice list as ruled articles with authority/date/reference metadata, public documents as a ruled register, support-point and emergency block, rail with edition date and authority.
- `/workspace` Operational home: summary strip (active incidents, resources by state, pending assessments), the live feed as record rows, quick record links, rail with section index and live state.
- Authenticated pages: section header + rail + record composition; detail pages put the record reference, state and owner in the rail and the tables in the body.
- `/platform`, `/settings`, `/team`, `/audit`: same shell, administrative rail (tenant, role, last update).

### Responsive

390 px: masthead stacks, the rail becomes a horizontal metadata strip above content (or is omitted), tables scroll in their own region, buttons keep 44 px targets. 1366 px: three-column shell (identity, content, rail). No horizontal page overflow at either size.

### RTL

Logical properties only (`margin-inline`, `border-inline`, `padding-block`), rail on the inline-end side, tables right-aligned via `text-align: start`. Verified in `ar-AE` and direction-checked in `fa-IR` and `he-IL`.

### Accessibility

Axe scans on representative pages, keyboard traversal of masthead/nav/rail, focus-visible unchanged, status never colour-only (stamp includes text), reduced-motion honoured, touch targets ≥ 44 px.

### Visual regression

Playwright `toHaveScreenshot` with animations disabled, `maxDiffPixelRatio: 0.01`, fonts and data awaited, dynamic regions masked. The spec seeds its own deterministic records with SQL (like the territorial spec) and restores branding, because `db:seed` creates only tenants and users. Baselines are committed for Linux (the CI platform). Matrix: six representative pages at 1366×900 and 390×844 in `en-GB`; plus one public-portal capture each for `pt-PT`, `de-DE`, `ar-AE`, `fa-IR`, `he-IL` and one custom-branded tenant.

## Verification

- Unit: shell navigation model per role, rail entry mapping, token/component rendering, status stamp semantics.
- Playwright behavioural: `/` is public-only, `/workspace` redirects anonymous users to login, login lands on `/workspace`, mobile navigation, existing branding/locale/territorial suites updated and green.
- Axe scans on `/`, `/login`, `/workspace`, `/settings`, `/territorial`, `/platform`.
- Visual: the matrix above.
- Full gates: `npm ci`, typecheck, lint, test, production build, E2E, terminology check.

## What is left to the builder

- Exact compositions and component anatomy inside each page.
- The visual matrix's final page list and masks.
- The rail's mobile collapse treatment.
- Token values within the stated scales.
