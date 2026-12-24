# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Municipal staff in a tenant backoffice: tenant administrators, operators and
  viewers who manage incidents, resources, risks, layers, documents, notices,
  support points, teams, participatory budget cycles and assembly records.
- Platform administrators who provision and administer municipalities.
- Members of the public who read municipal notices, documents and public
  information for one municipality.

## Product Purpose

Civitas is a multi-tenant municipal operations platform: a public information
portal and an operational backoffice for civil protection and municipal teams,
with live updates. The public portal is `/`; the authenticated operational
home is `/workspace`. Success means a municipality can run its operational
picture and public communication from one tenant-isolated system, on desktop
and in the field, without leaking one municipality's data into another's.

## Positioning

Tenant identity is resolved server-side and enforced by the database (RLS),
not by the UI, and the same platform serves both the public portal and the
private operational backoffice with realtime updates.

## Operating Context

Used in offices and in the field, often under time pressure during incidents.
Multiple municipalities share one deployment. Users may be on small laptops,
tablets or phones, with unreliable connectivity; realtime messages are hints to
refetch, never the source of truth. Public pages are read anonymously.

## Capabilities and Constraints

- Next.js App Router web app acting as a thin BFF over independently
  deployable services (identity, operations, geospatial, content, documents,
  participation, realtime, worker).
- Participation surfaces: public budget cycles and moderated citizen
  proposals (`/participation`), staff evaluation and results boards, and
  public/managed assembly records (`/assemblies`). Public digital voting
  is disabled until a verified citizen identity provider exists; assembly
  voting records are official aggregates, not digital votes.
- PostgreSQL/PostGIS, Redis, NATS JetStream and S3-compatible object storage.
- Multi-tenant with Row-Level Security; no default tenant and no
  client-chosen tenant.
- The interface must support 53 locales (one variant per language; Portuguese,
  English and Chinese have regional variants), including right-to-left
  languages (Arabic, Hebrew, Persian) and non-Latin scripts.
- Each municipality tenant is brandable from Settings (logo, accent colour,
  surface tint, typography) with a live preview and contrast-checked colours;
  branding is limited to four tokens and the Civitas identity is the default
  when a tenant has none.
- One Civic Record design system (DESIGN.md) across both editions: a shared
  shell, masthead navigation, Margin Rail, tokens and civic primitives. The
  portal reads as the published edition; the workspace operates the same
  record.
- Maps use MapLibre; document downloads use scoped signed URLs.
- Node.js 24, TypeScript, React 19.

## Brand Commitments

- Product name: Civitas.
- The new visual identity must be distinct from the two municipal reference
  products the user likes (their navy/teal and navy/orange systems); it should
  feel like the same family of serious municipal software without copying
  their colours, type or assets.
- No legacy reference-project identifiers, text or assets may appear in the
  product.
- Tenant branding must remain accessible: a tenant colour choice cannot be
  allowed to break contrast or focus visibility.

## Evidence on Hand

- `README.md`, `DESIGN.md`, `docs/architecture/`, `docs/operations/` and the
  workspace `AGENTS.md` describe the system and its constraints.
- `apps/web/e2e/a11y.spec.ts` and `apps/web/e2e/visual.spec.ts` are the
  accessibility and visual regression evidence; the rest of `apps/web/e2e/`
  covers the portal/workspace split, branding, locales, territorial flows
  and participation/assembly (`participation.spec.ts`,
  `participation-staff.spec.ts`, `assemblies.spec.ts`).
- Seed tenants Riverton and Northport exercise two municipalities.
- Integration and Playwright tests exercise tenant isolation, permissions,
  realtime reconciliation and document access.
- Reference material: local read-only checkouts of two municipal web products
  for visual study only.

## Product Principles

1. Tenant isolation is structural, never cosmetic.
2. Operational clarity wins under pressure: fast scanning, explicit state,
   no ambiguous colour.
3. Public information and internal operations are visibly separate.
4. Realtime is a hint; the API is the truth.
5. Accessible by default: keyboard, contrast, focus and legible type in every
   supported script.

## Accessibility & Inclusion

WCAG-conscious interface: semantic HTML, labels, keyboard operation, visible
focus and sufficient contrast. Right-to-left layouts and long translated strings
must remain usable. Emergency and severity information must not rely on colour
alone. The browser suite runs axe scans on the portal, sign-in, workspace,
settings, territorial and platform surfaces in both directions, walks the
workspace keyboard order, and keeps committed visual captures at 1366×900 and
390×844.
