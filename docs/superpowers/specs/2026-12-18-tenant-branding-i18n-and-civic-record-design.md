# Civic Record: tenant branding, 53-locale i18n and web visual identity

Date: 2026-12-18
Status: draft for approval
Scope: `apps/web`, `apps/identity`, `packages/contracts`, shared UI tokens and tests.
Order agreed with the product owner: **branding → i18n → visual**.

## Intent

The Civitas web app should look and feel like a purpose-built municipal
platform: trustworthy, operationally competent and visually distinctive. The
product owner wants the quality level of two municipal products they admire,
but an original Civitas identity with different colours and typography. They
also want the interface to support the same 53 locales as their other product
and each municipality tenant to be fully brandable.

The work is deliberately staged: branding introduces the theme layer, i18n
proves the layouts in every script and direction, and the visual identity is
applied last to a structurally complete interface.

## Goals

- Curated per-tenant branding (logo, accent, surface tint, font choice) with a
  server-side contrast guard and no arbitrary CSS.
- 53 locales with right-to-left support, locale-aware number/date formatting,
  a language switcher, and no hardcoded user-facing strings.
- A shared "Civic Record" visual identity: an operational workspace built on
  situation-board principles and a public portal built on official-journal
  qualities, expressed as one design system.
- Preserve every existing route, permission, tenant boundary, workflow and
  responsive behaviour.

## Non-goals

- No rewrite of the service architecture or RLS model.
- No arbitrary tenant HTML/CSS/JS, and no tenant-controlled layout.
- No translation of tenant data (incident notes, document titles, layer names).
- No new product modules.
- No per-tenant component sets or page layouts.

## Anti-goals

- A generic AI-SaaS look: soft gradient hero, Inter everywhere, nested cards.
- A whiteboard/Kanban/command-centre costume, or a newspaper pastiche.
- A tenant colour choice that breaks text contrast, focus visibility or status
  semantics.
- A locale stored globally, cached across tenants, or resolved from a
  client-supplied tenant identifier.
- Layouts that only work in English.

## Constraints

- Multi-tenant, fail closed: tenant identity is resolved server-side from the
  host and enforced by the services.
- Next.js App Router, React 19, TypeScript, Node.js 24; PostgreSQL/PostGIS,
  Redis, NATS and S3-compatible storage.
- Accessibility: WCAG 2.2 AA, keyboard, visible focus, colour never the only
  carrier of meaning, responsive from 390 px to desktop.
- Money/area/date formatting must use the active locale, not `en-GB`.
- Existing integration and Playwright suites must keep passing.

## Approaches and decisions

### Tenant branding

| Option | Trade-off |
|---|---|
| A. Columns on `tenants` | Fewest joins, but mixes optional presentation data with the tenant registry and makes partial updates clumsy. |
| B. Separate `tenant_branding` table keyed by `tenant_id` | Optional per tenant, independently auditable, clear ownership; one join on resolve. |
| C. External theme service | Independent scaling, but far too much machinery for four tokens. |

**Chosen: B.** One row per tenant, lazily defaulted, updated by tenant
administrators and platform administrators.

Token model (validated with Zod in `@civitas/contracts`):

- `logo_bytes` - validated PNG/WebP bytes, max 64 KB and 512×512, no SVG
  (SVG is an XSS vector). Stored in `tenant_branding` itself: the asset is tiny,
  it avoids adding object-storage credentials to the identity control plane,
  and it keeps one owner for the whole branding record.
- `logo_content_type`, `logo_alt` - required when a logo exists.
- `accent_color` - `#rrggbb`, used for primary actions and brand marks.
- `surface_tint` - `#rrggbb`, the paper tint of tenant surfaces.
- `font_key` - one of a vetted, bundled set with full script fallbacks.
- `updated_at`, `updated_by`.

The logo is served by a public tenant-scoped route with an ETag and the stored
content type; the resolve payload carries only a version/hash, never the bytes.

**Builder calls after review** (the owner may reverse any of them):

- Permission: reuse `admin:manage` with `requireTenantAdmin`, like the tenant
  profile. No new permission is added.
- Platform administrators use a separate `/platform/tenants/:id/branding`
  route, mirroring `/platform/tenants/:id/status`; tenant administrators use
  `/tenant/branding`, whose tenant always comes from the session.
- No RLS on `tenant_branding`: identity is the global control plane, like
  `tenants`, `users` and `tenant_profiles`. Cross-tenant access is enforced in
  the route and proven by integration tests (A cannot read or write B), plus
  a viewer-cannot-write test.
- Caching: the host→tenant registry caches in Redis for 60 s. Saving branding
  invalidates the tenant's host entries, exactly like the status route; the
  public tenant-info response keeps its 30 s max-age and is documented as
  eventually consistent within that window.
- Accent precedence: the Civic Record oxblood is the Civitas default. A
  tenant accent replaces the brand accent (primary actions and marks) but
  never status colours. No tenant branding means oxblood.
- There is no shared UI package: tokens and components stay in `apps/web`;
  only schemas go to `@civitas/contracts`.

Accessibility guard: the identity service computes WCAG relative luminance and
contrast ratios before persisting. An accent used behind white text must reach
4.5:1; a tenant tint must keep body text at 4.5:1 and focus rings at 3:1. When a
choice fails, the API returns the measured ratio and the nearest passing shade
instead of silently changing it. Status colours are never tenant-controlled.

Delivery: `/internal/tenants/resolve` and `/public/tenant-info` include the
branding tokens (colours, font key, logo version, alt text); the web layout
writes them as CSS custom properties (`--brand-accent`, `--brand-accent-ink`,
`--brand-surface`, `--brand-font`) on the document. No extra request, no flash
of unbranded content.

Logo upload uses the existing `admin:manage` authorization: `PUT` with a
multipart or binary body, magic-byte validation, dimension limits and an
explicit alt text. The target tenant comes from the session (tenant route) or
the URL (platform route), never from the body.

### Internationalisation

| Option | Trade-off |
|---|---|
| A. `next-intl` | App-Router-native server components, ICU messages, `Intl` helpers, no URL-prefix routing required; one focused dependency. |
| B. `i18next` + `react-i18next` | Mature and flexible, but client-oriented and needs more glue in server components. |
| C. Hand-rolled dictionaries | No dependency, but reimplements plurals, ICU and formatting badly. |

**Chosen: A (`next-intl`).**

- Exact locale set (53), one variant per language except Portuguese, English
  and Chinese: `ar-AE az-AZ be-BY bg-BG bs-BA ca-AD cnr-ME cs-CZ da-DK de-DE
  el-GR en-GB en-US es-ES et-EE fa-IR fi-FI fr-FR he-IL hi-IN hr-HR hu-HU
  hy-AM id-ID is-IS it-IT ja-JP ka-GE ko-KR lb-LU lt-LT lv-LV mk-MK ms-MY
  mt-MT nb-NO nl-NL pl-PL pt-BR pt-PT ro-RO ru-RU sk-SK sl-SI sq-AL sr-RS
  sv-SE th-TH tr-TR uk-UA vi-VN zh-CN zh-TW`. `ar-AE`, `fa-IR` and `he-IL` are
  RTL. Locale metadata (native name, direction, `Intl` tag) lives in one config
  module; the language picker shows native names, never flags.
- Negotiation order: authenticated user preference → cookie → tenant default →
  `Accept-Language` → `en-GB`. The tenant comes from the resolved host; a
  locale can never select a tenant.
- Source catalog: `en-GB` (the current UI language). The tenant default is
  optional (`tenant_profiles.default_locale`, nullable), edited by tenant
  administrators. The seed leaves it unset, so today's English test suite is
  unchanged; a municipality sets its own language (for example `pt-PT`).
  Anonymous visitors may always override with the language switcher, which
  writes a cookie; signed-in users persist `users.locale` and the database
  preference wins.
- `users.locale` is added in identity; anonymous visitors use the cookie.
- RTL: `<html dir>` from locale metadata; all new CSS uses logical properties.
- Formatting: shared `Intl` helpers replace every hardcoded `en-GB`
  `toLocaleString`.
- Translation: catalogs are machine-translated as the owner requested, marked
  as machine output in file metadata, and reviewed later. A parity script
  enforces identical key sets and placeholder preservation across all 53.
- Service error codes are mapped to translated messages in the web app where a
  code exists; free-text upstream errors fall back to the service message
  (documented limitation).

### Visual identity

Mode per surface: the backoffice is **Operate**; public notices, documents and
support information are **Read**; the public landing page may be **Persuade**.

## Direction contract (Civic Record)

- **THESIS:** A municipal platform as a living civic record: the workspace is
  the working edition, the portal is the published edition. It refuses the
  generic SaaS dashboard and the command-centre costume.
- **OWN-WORLD:** Paper and ink with one oxblood seal. Palette: paper
  `#F6F1E6`, ink `#1A1713`, oxblood `#7A2530`, annotation blue `#35506B`;
  status amber/red/green reserved for meaning. Type: Atkinson Hyperlegible
  Next for interface text (distinctive, built for low-vision legibility) and
  Source Serif 4 for headings, references and published prose, with Noto
  fallbacks per script. Square-ish 3-4 px surfaces, hairline rules, tabular
  numerals, no gradients. Components: ruled ledgers, margin notes, stamped
  state labels, dense official tables.
- **STORY:** A municipal operator scans today's incidents and assessments,
  sees state and ownership at a glance, opens one record, acts, and returns;
  a citizen finds a notice, checks its authority and date, and trusts what
  they read.
- **FIRST VIEWPORT:** Workspace: masthead with product and tenant names over a
  double rule, a summary strip of live counts, a vertical margin rail carrying
  the section index, and a front-page grid of numbered records with state and
  reference in the rail. Portal: the same masthead and rail, with the latest
  notices set as readable articles under authority and date lines.
- **FORM:** `seed: none (pinned)` - "The operational workspace and public
  portal as separate design surfaces ... a unified design language", using
  situation-board principles for Operate and official-journal qualities for
  Read/Persuade, without reproducing a whiteboard, Kanban, control room,
  newspaper or government website.
- **FINISH:** `unreviewed and undocumented is unfinished; this build ends with
  the finish review, the verdict, DESIGN.md, and every shipping raster carrying
  its provenance`

The signature element is the **margin rail**: in the workspace it carries live
state, reference and ownership; in the portal it carries issuing authority,
publication date and document reference. It is the same object at two
densities, and it is the one place where the identity behaves structurally
rather than decoratively.

## Phases

1. **Branding foundation.** Migration, contracts, identity routes, resolve
   payload, contrast guard, web theme variables, tenant settings UI, logo
   upload/serving, tests (RLS, contrast, cross-tenant access, cache
   invalidation).
2. **i18n foundation.** `next-intl`, locale config, negotiation, user locale,
   language switcher, RTL, `Intl` helpers, catalog extraction, 53 machine
   catalogs, parity tests, Playwright checks in `pt-PT`, `en-GB` and `ar-AE`.
3. **Visual identity.** Token layer, global styles, shell (masthead, rail,
   navigation), every page and component restyled, responsive states,
   accessibility audit, Playwright screenshots, DESIGN.md.

Each phase ends with `npm run typecheck`, `npm run lint`, `npm test`,
`npm run build` and the Playwright suite green.

## What is left to the builder

- Exact component anatomy and page compositions inside the Civic Record
  direction (the surface briefs will carry the detailed contracts).
- The final font pair and palette shades after contrast measurement.
- Catalog file layout and translation batching.
- The precise branding admin form layout.

## Verification

- Unit: contrast calculations, token validation, placeholder parity, locale
  negotiation, `dir` selection.
- Integration: tenant A cannot read or write tenant B's branding (identity is
  the control plane, so this is route-level authorization rather than RLS); a
  viewer cannot change branding; invalid colours are rejected with measured
  ratios; locale preference is per user and never crosses tenants.
- Playwright: tenant A and B render different accents; language switch to
  `pt-PT`, `ar-AE` (RTL) and `ja-JP`; no horizontal overflow at 390 px in the
  longest strings; existing territorial lifecycle stays green.
- Manual: browser inspection at 1366×900 and 390×844 against the references'
  craft level (not their identity).

## Performance

- Branding rides the existing tenant resolve request; no new client fetch.
- One locale's messages are loaded server-side per request; no 53-catalog
  client bundle.
- Fonts are self-hosted, subset and preloaded; only the selected tenant font
  and script fallbacks load.
- No new blocking scripts; visual work keeps the current LCP/CLS budget.
