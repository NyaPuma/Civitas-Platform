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
| `npm run e2e -w @civitas/web -- e2e/live-map.spec.ts` | Live map, pulse and reduced motion, 390 px, services directory | Full stack, seed data and `SEED_ADMIN_PASSWORD` |
| `npm run e2e -w @civitas/web -- e2e/a11y.spec.ts` | Axe scans and the workspace keyboard walk | Full stack, seed data and `SEED_ADMIN_PASSWORD` |
| `npm run e2e -w @civitas/web -- e2e/visual.spec.ts` | Visual regression matrix | Full stack, seed data, `SEED_ADMIN_PASSWORD` and the Linux baselines |
| `npm run e2e -w @civitas/web -- e2e/open-data.spec.ts` | Open data catalogue: staff lifecycle, tenant isolation fixtures (Alderbank/Brookhaven), public OGC/DCAT access, axe + visual | Full stack, migrations applied (geospatial `008`), seed data |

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

### PostGIS on an existing volume

The PostgreSQL image ships PostGIS and the init script runs
`CREATE EXTENSION IF NOT EXISTS postgis` for every database that stores
geometry (`infra/postgres/init/01-roles-and-databases.sql`). The init script
only runs on an empty volume, and the migrator roles cannot install
extensions, so an existing `postgres-data` volume needs it provisioned once as
the superuser:

```bash
for db in civitas_operations civitas_operations_test civitas_content civitas_content_test; do
  docker compose exec -T postgres psql -U postgres -d "$db" \
    -c 'CREATE EXTENSION IF NOT EXISTS postgis;'
done
```

The geospatial databases already had PostGIS before this phase.

### Participation databases on an existing volume

The init script also creates `civitas_participation` and
`civitas_participation_test` with their role grants, so an existing
`postgres-data` volume needs the same provisioning once as the superuser:

```bash
for db in civitas_participation civitas_participation_test; do
  docker compose exec -T postgres psql -U postgres \
    -c "CREATE DATABASE $db OWNER civitas_migrator"
  docker compose exec -T postgres psql -U postgres -d "$db" -v ON_ERROR_STOP=1 <<SQL
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE $db TO civitas_app;
GRANT CONNECT ON DATABASE $db TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;
SQL
done
```

Run it only when the databases are missing (`CREATE DATABASE` fails if they
already exist). The participation service needs no PostGIS extension.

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

## Live map and municipal services coverage

The live map, the public service pages, anonymous reports and the events
agenda are covered at every level:

| Layer | File | What it proves |
|---|---|---|
| Web unit | `apps/web/src/lib/public-pins.test.ts` | Severity-to-pulse mapping (critical/high only), resolved and out-of-range pins dropped, the flattened projection shape, static event pins |
| Contracts unit | `packages/contracts/test/incidents.test.ts` | Geometry bounds, `road_closure`, source and report category, public pin, report and sanitized tracking schemas |
| Web unit | `apps/web/src/lib/incident-tracking.test.ts`, `apps/web/src/components/public-tracking.test.tsx` | SLA overdue boundaries, query-code parsing, anonymized timeline rendering and also-reported/SLA presentation |
| Contracts unit | `packages/contracts/test/realtime.test.ts` | `public-map` is a known topic and its notification carries no payload |
| Operations integration | `apps/operations/test/integration/incidents.test.ts` | Geometry persisted and returned, staff pins public, a report hidden until accepted and gone after resolve, cross-tenant absence, unknown host 404, stale version 409 |
| Operations integration | `apps/operations/test/integration/public-reports.test.ts` | Anonymous report creates a moderated incident with a tracking code and SLA, nearby duplicates merge without a version/history bump, distant/different-category/resolved/old/staff/foreign reports do not merge, unknown host 404, bursts are 429 before insert, and a honeypot writes nothing |
| Operations integration | `apps/operations/test/integration/tracking.test.ts` | Public tracking covers every lifecycle stage, direct reported-to-resolved timelines, code normalization, also-reported counts, sanitized projections, generic cross-tenant/malformed 404s and rate limiting |
| Content integration | `apps/content/test/integration/events.test.ts` | Event CRUD with `content:write`, public list of published upcoming events by host, drafts and expired events absent, cross-tenant isolation |
| Realtime integration | `apps/realtime/test/integration/gateway.test.ts` | Anonymous host-scoped connection limited to `public-map`, separate quota, tenant-scoped hints, authenticated behaviour unchanged |
| Worker | `apps/worker/test/unit/topics.test.ts`, `apps/worker/test/integration/projection.test.ts` | Located incident hints forwarded to `public-map`, unlocated ones not |
| Browser | `apps/web/e2e/live-map.spec.ts` | A staff pin pulses on the anonymous portal without reload and disappears on resolve, the workspace shows the same layer, reduced motion stops the ring, no overflow at 390 px, a secretariat links to its service page |
| Browser | `apps/web/e2e/services.spec.ts` | `/alerts` and `/roads` show only the public located projection: no title, description or place text leaks, and roads lists closures only |
| Browser | `apps/web/e2e/suggest.spec.ts` | A citizen reports in `pt-PT`, receives a tracking code and follows the public timeline through staff acceptance; a nearby duplicate merges with a shared code and count; staff sees SLA/count fields; unknown codes and hosts fail closed |
| Browser | `apps/web/e2e/events.spec.ts` | Creating and publishing an event shows it in the agenda and as a static pin |

Five environment values bound anonymous traffic and report handling:
`PUBLIC_REPORT_RATE_LIMIT_PER_MINUTE` (default 10, per tenant+IP),
`PUBLIC_REPORT_GLOBAL_RATE_LIMIT_PER_MINUTE` (default 120, per tenant across
all IPs), `PUBLIC_REPORT_SLA_HOURS` (default 72), and
`PUBLIC_TRACK_RATE_LIMIT_PER_MINUTE` (default 30, applied per tenant+IP and
per tenant across IPs). `REALTIME_ANON_MAX_CONNECTIONS_PER_TENANT` (default
200) bounds anonymous realtime connections. The live-map browser specs need
the full stack and seed data, like the other signed-in suites.

## Participation and assembly coverage

Architecture and limitations are documented in
[participation.md](../architecture/participation.md) and
[permissions-participation.md](../architecture/permissions-participation.md).
Public digital voting is disabled until an operator configures a real
citizen identity provider; in tests the ballot path is exercised with the
development fixture provider (which production refuses at startup) and with
a local stub IdP driving the real OIDC login flow.

Focused commands:

```bash
npm test -w @civitas/participation
npm run test:integration -w @civitas/participation
npm run migrate -w @civitas/participation
npm run e2e -w @civitas/web -- e2e/participation.spec.ts e2e/participation-staff.spec.ts e2e/assemblies.spec.ts
```

| Layer | File | What it proves |
|---|---|---|
| Contracts unit | `packages/contracts/test/participation.test.ts` | Cycle/proposal state machines, window and budget validation, the greedy allocation order and budget ceiling, role matrix (tenant admin all five permissions; operator read+review; viewer read) |
| Participation unit | `apps/participation/test/unit/voter-identity.test.ts` | Fixture provider is refused in production; unconfigured OIDC provider fails closed; partial OIDC config is a startup error naming the missing keys; eligibility claim extraction, NIF normalization and HMAC hashing |
| Participation unit | `apps/participation/test/unit/voter-login.test.ts` | Authorize URL shape (state, nonce, PKCE S256), single-use login-state consumption, token-exchange request shape, `returnTo` host validation |
| Participation integration | `apps/participation/test/integration/cycles.test.ts`, `proposals.test.ts`, `assessments.test.ts` | Cycle lifecycle and window rejection, anonymous submission only in `submission`, published-only public projection, evaluation board append-only rows, cross-tenant 404s |
| Participation integration | `apps/participation/test/integration/eligibility.test.ts` | Import stores only HMACs (raw identifiers absent from the database and the response), normalization dedupes, re-import is all duplicates, `participation:manage` required, foreign cycle 404, counts-only summary, exactly one counts-only `participation.eligibility.imported` outbox event |
| Participation integration | `apps/participation/test/integration/voter-login.test.ts` | Full stub-IdP flow (login → callback → nonce → ballot), NIF not in the registry denied, tampered/expired/replayed state and foreign `returnTo` refused, missing claim denied, rate-limit boundary 429, same NIF under two IdP subjects casts once (second ballot 409) |
| Participation integration | `apps/participation/test/integration/voting.test.ts`, `results.test.ts` | Nonce single use, duplicate prevention via `voter_registry`, identity-separated ballots, allocation never exceeds budget, published snapshot recompute fails closed |
| Worker integration | `apps/worker/test/integration/participation-retention.test.ts` | Retention sweep deletes only receipts older than the window across tenants, ballots and `voter_registry` survive, second run deletes 0 |
| Participation integration | `apps/participation/test/integration/assemblies.test.ts`, `public-assemblies.test.ts`, `outbox.test.ts` | Meetings/agenda/motions/aggregate voting records, public projection without internal ids, outbox envelope shape |
| Browser | `apps/web/e2e/participation.spec.ts` | Citizen sees only the published cycle/proposals; drafts never leak |
| Browser | `apps/web/e2e/participation-staff.spec.ts`, `apps/web/e2e/assemblies.spec.ts` | Review/results and assembly management boards against the running stack |

- Participation integration tests use `TEST_PARTICIPATION_DATABASE_URL` and
  `TEST_PARTICIPATION_MIGRATION_URL` (the `civitas_participation_test`
  database) and are skipped when they are unset (`describe.skipIf`), like
  the identity suite. The worker retention test reuses the same two
  variables (read in `apps/worker/test/helpers.ts`, gated on
  `participationIntegrationEnabled`) and migrates the participation
  migrations against that test database; the worker itself needs
  `PARTICIPATION_DATABASE_URL` plus `PARTICIPATION_RECEIPTS_RETENTION_DAYS`
  (default 90) and `PARTICIPATION_RETENTION_INTERVAL_MS` (default daily)
  at runtime.
- **Stub-IdP harness** (`apps/participation/test/stub-idp.ts`):
  `startStubIdp()` runs a local RS256 IdP (JWKS at `/jwks`, authorize at
  `/authorize`, token at `/token`) with single-use codes and PKCE
  verification at exchange time. Tests choose the identity with
  `setIdentity({ subject, claims })`, validate the service's login
  redirect with `authorizeUrl` (state, nonce and PKCE S256 required),
  and follow it to the callback; `signIdToken` mints tokens directly for
  assertion-endpoint tests. The primary configuration under test is the
  `nif` eligibility claim.
- The voter-login integration flow runs against that stub IdP plus the
  participation test database and Redis: login 302 → callback 302 with
  `#voterNonce` → ballot cast, exactly one ballot and registry row
  holding the eligibility HMAC. The fixture journey in `voting.test.ts`
  and the browser specs remains the regression path for fixture mode.
- On an existing volume those databases must exist first: the init script
  only runs on an empty volume, so provision them once as the PostgreSQL
  superuser (see *Participation databases on an existing volume* above).
  The migrator role cannot create databases or extensions; the
  participation service needs no PostGIS.
- Fresh-database check: create a throwaway database as the superuser
  (`CREATE DATABASE civitas_participation_fresh OWNER civitas_migrator`),
  grant the same `civitas_app`/`civitas_relay` privileges as the snippet
  above, run `apps/participation` migrations against it with
  `PARTICIPATION_MIGRATION_URL` pointed at the new database (migrations
  001–008), then verify the tables and RLS policies exist — including
  `voter_eligibility` and the
  `participation_retention_tenant_ids` function — and drop the throwaway
  database afterwards. Existing volumes are unaffected;
  `npm run db:migrate` stays idempotent against them.
- The browser specs need the full stack with seed data. The full E2E suite
  runs against one tenant, so start the stack with the raised test quota
  `RATE_LIMIT_HTTP_PER_MINUTE=20000` (production keeps the default 600);
  CI does the same.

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
