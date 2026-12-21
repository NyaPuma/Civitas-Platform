# Testing

Vitest owns unit and component tests; Playwright owns the browser tests under
`apps/web/e2e/`. `apps/web/vitest.config.ts` excludes the Playwright directory.

## Commands

| Command | Scope | Requires |
|---|---|---|
| `npm test` | Unit and integration tests of every workspace (Vitest) | `.env` and Docker infrastructure for integration tests |
| `npm run test:integration` | Integration tests only, per workspace | `.env` and Docker infrastructure |
| `npm run typecheck` | TypeScript across all workspaces | Nothing |
| `npm run lint` | ESLint at the repository root | Nothing |
| `npm run check` | `typecheck` + `lint` + `test` | As for `npm test` |
| `npm run build` | Production build of every workspace | Installed dependencies |
| `npm run e2e -w @civitas/web` | Playwright browser tests | Full stack, seed data and `SEED_ADMIN_PASSWORD` |
| `npm run e2e -w @civitas/web -- e2e/a11y.spec.ts` | Axe scans and the workspace keyboard walk | Full stack, seed data and `SEED_ADMIN_PASSWORD` |
| `npm run e2e -w @civitas/web -- e2e/visual.spec.ts` | Visual regression matrix | Full stack, seed data, `SEED_ADMIN_PASSWORD` and the Linux baselines |

Focused runs while working on branding:

```bash
npm test -w @civitas/contracts
npm test -w @civitas/web
npm test -w @civitas/identity
npm run test:integration -w @civitas/identity
npm run e2e -w @civitas/web -- e2e/branding.spec.ts
```

## Required infrastructure

Node.js 24 or newer, then:

```bash
npm install
npm run keys:generate   # .env and development Ed25519 keys
npm run infra:up        # postgres, redis, nats and object storage
npm run db:migrate
npm run db:seed
npm run dev             # or npm run compose:up for containers
```

- Identity integration tests use a separate test database configured by
  `TEST_IDENTITY_DATABASE_URL` and `TEST_IDENTITY_MIGRATION_URL`. They are
  skipped when those variables are unset (`describe.skipIf`).
- Playwright loads the root `.env`, targets
  `http://riverton.localhost:3000` (override with `E2E_BASE_URL`), runs one
  worker and needs the web app plus every service it calls. The branding spec
  runs serially with a 180 s per-test timeout because Next.js compiles routes
  on first hit.

## Seeded tenants

`npm run db:seed` creates two municipalities and their users:

| Tenant | Host | Users |
|---|---|---|
| Riverton | `riverton.localhost` | `admin@riverton.test` (tenant admin), `ops@riverton.test` (operator), `viewer@riverton.test` (viewer) |
| Northport | `northport.localhost` | `admin@northport.test` (tenant admin) |

`platform@civitas.test` is a platform administrator and a Riverton member. All
seeded users have the password in `SEED_ADMIN_PASSWORD` (the README development
fixture default is `dev-only-admin-password`). Both tenants start with the
default branding and no logo.

## Branding coverage

| Layer | File | What it proves |
|---|---|---|
| Contracts unit | `packages/contracts/test/contrast.test.ts` | WCAG luminance and ratio, ink choice, the three pairs and their minima, suggestions that pass |
| Contracts unit | `packages/contracts/test/tenant-branding.test.ts` | Branding schemas, lowercase hex, font keys, logo upload shape, public projection, defaults for old resolve payloads |
| Identity unit | `apps/identity/test/unit/branding-contrast.test.ts` | Server assertion accepts the default and rejects unreadable accents with ratio, minimum, surface and a passing suggestion |
| Identity integration | `apps/identity/test/integration/tenant-branding.test.ts` | Defaults, persistence, logo preserved on colour update, admin-only writes (operator and viewer get 403), contrast rejection, alt text rejected outside the logo endpoint, cross-tenant read/write isolation, host-scoped logo, public info, ETag/304, new ETag after replacement, unknown host 404, magic-byte and size/dimension validation, replace and remove, host-cache invalidation and stale-entry handling |
| Web unit | `apps/web/src/lib/branding.test.ts` | Exactly four emitted brand properties, font-key mapping, ink choice, contrast rows, invalid input, lowercase normalisation, unrounded pass/fail, suggestion targets, preview alias overrides |
| Web unit | `apps/web/src/lib/palette.test.ts` | Brand and severity palettes stay separate, severity roles are the documented set, support-point kinds never map to severity |
| Browser | `apps/web/e2e/branding.spec.ts` | The full workflow against the running stack (below) |

The branding browser spec covers:

- a tenant admin brands one tenant without touching another;
- an unreadable accent is explained, suggested and blocks saving;
- an incomplete colour is invalid and blocks saving;
- a suggestion fixes contrast and re-enables saving;
- the identity service still rejects an inaccessible accent when the client
  gate is bypassed;
- a logo uploaded in Settings shows in the header and preview until removed;
- changing the brand font restyles the preview heading;
- the preview shows a draft accent before saving and the saved seal band
  matches after saving;
- a viewer sees the branding form disabled;
- the public portal and the backoffice show the same tenant identity;
- the header and contrast panel fit at 390 px;
- Arabic renders the header and preview right-to-left without overflow.

The spec is repeatable: `afterEach` restores colours, font, logo and locale for
both tenants even when an assertion fails, and the logo test uses a 1×1 PNG.

## Civic Record coverage

The shell, navigation and design system (documented in
[DESIGN.md](../../DESIGN.md)) are covered at three levels:

| Layer | File | What it proves |
|---|---|---|
| Web unit | `apps/web/src/lib/navigation.test.ts` | Anonymous visitors get only public destinations; members get the operational sections; Team and Audit require `admin:manage`; Platform requires `platformAdmin` |
| Web unit | `apps/web/src/components/civic/*.test.ts(x)` | The primitives render their semantics: stamps and tones, metadata lists, record rows, summary cells, rail labelling and empty rail, masthead identity and sign-out |
| Browser | `apps/web/e2e/workspace.spec.ts` | The live workspace feed and rail, the Team section for an administrator, the record rail, the mobile menu disclosure and right-to-left rendering without overflow at 390 px |
| Browser | `apps/web/e2e/portal.spec.ts` | `/` is the public edition: notices, issuing authority, edition rail, and no incident text |
| Browser | `apps/web/e2e/locale.spec.ts` | `/` never renders the operational feed; anonymous `/workspace` redirects to `/login`; sign-in lands on `/workspace`; German at 390 px does not overflow |
| Browser | `apps/web/e2e/a11y.spec.ts` | Axe scans and the workspace keyboard walk |
| Browser | `apps/web/e2e/visual.spec.ts` | The visual regression matrix |

### The `/` and `/workspace` split

`/` is the public portal for everyone, including staff. `/workspace` is the
authenticated operational home: an anonymous request is redirected to
`/login`, an already signed-in visitor to `/login` is redirected to
`/workspace`, and the sign-in form navigates there on success. The navigation
list is derived from the session, but every page keeps its own authorization
guard; hiding a link is never the security boundary.

### Accessibility scans

```bash
npm run e2e -w @civitas/web -- e2e/a11y.spec.ts
```

axe-core runs with the `wcag2a`, `wcag2aa` and `wcag22aa` tags on `/`,
`/login`, `/` in Arabic, and, signed in, `/workspace`, `/settings`,
`/territorial` and `/platform`. Only serious and critical violations fail the
test. The same spec walks the `/workspace` tab order: the skip link is the first
stop, every masthead link is reachable, every stop draws a visible focus
indicator, and the rail does not trap focus.

### Visual regression

```bash
npm run e2e -w @civitas/web -- e2e/visual.spec.ts
```

Playwright compares 15 committed captures with `maxDiffPixelRatio: 0.01`,
animations disabled and dynamic regions (dates, connection dots, tenant
creation times) masked: ten views (portal, login, workspace, incident detail,
map, territorial, settings and platform at 1366×900, plus the portal and the
workspace at 390×844) and the portal in `pt-PT`, `de-DE`, `ar-AE`, `fa-IR` and
`he-IL`. The spec creates its own tenant and fixed records with SQL, signs in,
and removes them afterwards, so unrelated development data never reaches a
capture. Baselines are committed for Linux only, the CI platform; a local run on
another platform will differ and must not update them.

## Translation caveat

The web app has 53 locale catalogs. `en-GB.json` is the source and `pt-PT.json`
is the hand-written Portuguese (Portugal) translation. **The remaining 51
catalogs are machine translations and have not been reviewed by native
speakers yet**; treat them as drafts until a native review is recorded in
`apps/web/messages/README.md`. `apps/web/src/lib/messages.test.ts` enforces key
and ICU-placeholder parity across all catalogs, including the branding strings.

## Not automated

- axe asserts serious and critical WCAG 2.x A/AA violations only, on the
  scanned pages. Moderate and minor findings are not asserted, and focus order
  beyond the one workspace walk, reduced motion, touch-target sizing, zoom and
  screen-reader output still need manual review.
- Right-to-left behaviour is asserted with Arabic only. The visual matrix also
  captures the portal in `fa-IR` and `he-IL`, but compares pixels rather than
  behaviour.
- Contrast is verified for the three configured pairs, not as a full-page
  audit.
