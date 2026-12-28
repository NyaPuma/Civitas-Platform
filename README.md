# Civitas

Multi-tenant municipal operations platform: public information portal,
operational backoffice, live WebSocket updates and independently deployable
services.

## Architecture at a glance

| Deployable | Responsibility | Port |
|---|---|---|
| `apps/web` | Next.js App Router portal and thin BFF | 3000 |
| `apps/identity` | Identity and tenant registry, sessions, provisioning | 4001 |
| `apps/operations` | Operational domain API (incidents, outbox) | 4002 |
| `apps/realtime` | WebSocket gateway: authenticated tenant rooms plus the anonymous `public-map` hint topic | 4003 |
| `apps/worker` | Outbox relay, durable consumers, audit projection, GIS import, tenant-fair territorial analysis scheduling and recovery | 4004 |
| `apps/geospatial` | Tenant-scoped layers, features, viewport queries, vector tiles, imports | 4005 |
| `apps/content` | Public content bounded context: municipal notices, events and the public read projection | 4006 |
| `apps/documents` | Document and media metadata, streamed uploads, scoped signed URLs | 4007 |
| `apps/participation` | Participatory budget cycles, anonymous moderated proposals, technical evaluation, assembly records; ballot infrastructure present but public voting disabled (no verified citizen identity provider) | 4008 |

Shared packages: `@civitas/contracts` (versioned schemas), `@civitas/tenancy`
(tenant context and rooms), `@civitas/db` (pool, RLS transactions,
migrations), `@civitas/service-kit` (HTTP runtime, auth, health, metrics),
`@civitas/observability` (logs, trace context, metrics) and
`@civitas/testing`.

Infrastructure: PostgreSQL (one database per service, Row-Level Security for
tenant-owned tables, PostGIS for geospatial data), Redis (cache and ephemeral
realtime fan-out) and NATS JetStream (durable events, outbox + idempotent
consumers).

## Getting started

```bash
npm install
npm run keys:generate   # .env + development Ed25519 key pair
npm run infra:up        # postgres, redis, nats and object storage via Docker Compose
npm run db:migrate
npm run db:seed
npm run dev
```

Then open `http://riverton.localhost:3000`. `/` is the public portal; the
operational workspace is `/workspace`, reached after signing in with
`admin@riverton.test` / `dev-only-admin-password` (development fixtures).

Run everything in containers instead:

```bash
npm run compose:up      # docker compose --profile apps up -d --build --wait
```

## Quality gates

```bash
npm run check   # typecheck + lint + unit/integration tests
npm run build
npm run e2e -w @civitas/web   # browser tests: infra up, seed applied, stack running
```

`npm test` runs the Vitest suites of every workspace, including integration
tests that need the Docker infrastructure and `.env`. Playwright tests live in
`apps/web/e2e/` and are never collected by Vitest; the suite includes the axe
accessibility scans (`e2e/a11y.spec.ts`), the visual regression matrix
(`e2e/visual.spec.ts`) and the live-map, services, suggestion and events flows,
and [testing.md](docs/operations/testing.md) records their focused commands.

Security boundaries are tested explicitly: RLS isolation as the restricted
database role, cross-tenant API access, socket subscription authorization
and idempotent event processing.

Contribution and repository policy (required checks, branch protection,
dependency updates, security reporting) is documented in
[docs/operations/repository-governance.md](docs/operations/repository-governance.md).

## Documentation

- [Design system](DESIGN.md): the Civic Record philosophy, tokens, components,
  portal/workspace split, the live map and its pulse and visibility rules, the
  services directory, Margin Rail, branding boundaries, responsive and RTL
  rules, accessibility and how to extend it.
- [Tenant branding](docs/architecture/tenant-branding.md): ownership,
  isolation, the four tokens, logo limits, contrast rules, host-resolved
  routes and caching.
- [Design tokens](docs/architecture/design-tokens.md): `--brand-*`, the aliases
  they feed, the scales, the MapLibre mirror, the live-map markers and the
  Civitas-owned severity palette.
- [Accessibility](docs/architecture/accessibility.md): automated scans,
  contrast, focus, keyboard, RTL, non-Latin scripts and form announcements.
- [Testing](docs/operations/testing.md): commands, infrastructure (including
  the one-time PostGIS provision), seeded tenants, branding, Civic Record and
  live-map coverage, axe and visual regression, and the machine-translation
  caveat.
- [Participation and assembly](docs/architecture/participation.md): service
  boundary, cycle/proposal lifecycles, the (disabled) voter identity
  boundary, greedy allocation, assembly aggregate records, realtime/audit
  events and limitations (public voting disabled, no receipt deletion job
  yet, EUR formatting).
- [Participation permissions](docs/architecture/permissions-participation.md):
  the five permissions, the role matrix and the routes each one gates.
- [Open data catalogue](docs/architecture/open-data.md): tenant-controlled
  publication of geospatial layers as public datasets, the public catalogue,
  read-only OGC API - Features Core-shaped and DCAT-AP JSON-LD interfaces
  (proposed; see [ADR-0015](docs/architecture/adr/ADR-0015-open-data-catalogue.md)).

## Principles

- Tenant identity is resolved server-side and enforced by the database, not
  by the UI.
- Each service owns its data; cross-context flows use versioned events.
- Realtime messages are hints to refetch, never the source of truth.
- No default tenant, no client-chosen tenant, no silent global scope.

Development fixtures and the default passwords are for local use only and
must never be deployed to production.
