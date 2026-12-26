# Participation permissions

The participation phase adds five permissions, defined once in
`PARTICIPATION_PERMISSIONS` (`packages/contracts/src/roles.ts`) and spread
into `PERMISSIONS`. Role grants live in the same file's
`ROLE_PERMISSIONS`; a permission is never inferred from navigation — every
route checks it server-side with `requirePrincipal(..., permission)`.

## The five permissions

| Permission | Grants |
|---|---|
| `participation:read` | Read cycles, proposals, assessments, results and assembly records in staff projections; read eligibility-roll counts (never identifiers); subscribe to the `participation` realtime topic |
| `participation:manage` | Create/edit cycles; edit proposal content and link documents; compute result snapshots; import per-cycle eligibility rolls |
| `participation:review` | Technical evaluation board: append assessments and triage proposals (`under_review`, `needs_info`, `approved`, `rejected`) |
| `participation:publish` | Cross the public boundary: publish cycles, publish proposals/results, recompute published tallies; publish cycle transitions |
| `assembly:manage` | All assembly writes: meetings, agenda items, motions/amendments, aggregate voting records and their publication |

## Role matrix

| Role | participation:read | participation:review | participation:manage | participation:publish | assembly:manage |
|---|---|---|---|---|---|
| `tenant_admin` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `operator` | ✓ | ✓ | — | — | — |
| `viewer` | ✓ | — | — | — | — |

`tenant_admin` receives all five (via `...PARTICIPATION_PERMISSIONS`).
Operators can read and review (assess/triage) but cannot manage cycles,
edit content, compute/publish results, or touch assembly records.
Viewers are read-only. Platform administrators get no implicit tenant
participation grant; tenant membership still decides.

This matrix is asserted in `packages/contracts/test/participation.test.ts`.

## Routes each permission gates

Staff routes are on the participation service (`apps/participation/src/routes/`).
The permission check runs before any id from the URL or body is trusted.

### `participation:read`

- `GET /participation/cycles`, `GET /participation/cycles/:id`
- `GET /participation/proposals`, `GET /participation/proposals/:id`
- `GET /participation/cycles/:id/results`
- `GET /participation/cycles/:id/eligibility` (counts per batch only — never identifiers or hashes)
- `GET /assemblies`, `GET /assemblies/:id`,
  `GET /assemblies/:id/agenda-items/:itemId/motions/:motionId/versions`
- Realtime topic `participation` (`TOPIC_PERMISSIONS` in
  `packages/contracts/src/realtime.ts`); anonymous connections are never
  subscribed to it.

### `participation:manage`

- `POST /participation/cycles`, `PATCH /participation/cycles/:id`
- `POST /participation/cycles/:id/transition` — except the publishing
  actions below
- `PATCH /participation/proposals/:id` (content edit; published proposals
  are immutable), `POST /participation/proposals/:id/documents`
- `POST /participation/cycles/:id/results` (compute snapshot)
- `POST /participation/cycles/:id/eligibility/imports` (load a roll batch; raw identifiers are hashed server-side and never stored — see [participation.md](participation.md))

### `participation:review`

- `POST /participation/proposals/:id/assessments`
- `POST /participation/proposals/:id/status` — triage statuses only;
  setting status `published` requires `participation:publish` instead

### `participation:publish`

- `POST /participation/cycles/:id/transition` with action `publish` or
  `publish_results`
- `POST /participation/proposals/:id/status` with status `published`,
  and `POST /participation/proposals/:id/publish`
- `POST /participation/cycles/:id/results/publish`
- `POST /participation/cycles/:id/results/recompute` (staff tally
  recompute; fails closed when it disagrees with the published snapshot)

### `assembly:manage` (tenant-admin only in practice)

Every assembly write, including its publication step:

- `POST /assemblies`, `PATCH /assemblies/:id`,
  `POST /assemblies/:id/transition`
- `POST /assemblies/:id/agenda-items`, `PATCH` an agenda item
- `POST .../motions`, `POST .../motions/:motionId/amendments`,
  `POST .../motions/:motionId/status`
- `POST .../motions/:motionId/voting-records`,
  `POST .../voting-records/:recordId/publish`

Only `tenant_admin` holds `assembly:manage`, so operators and viewers
are denied at the route (403), not merely hidden a link.

## Not gated by these permissions

- **Public routes** (`/public/participation/cycles`,
  `/public/proposals`, `/public/assemblies`, results) are
  unauthenticated and host-resolved; they expose only published
  projections. No permission is involved and no tenant id is accepted.
- **Ballot and login routes** (`/public/voter/login`, `/voter/callback`,
  `/voter/assertion`, `/cycles/:id/ballots`) are gated by the configured
  voter identity provider and the per-cycle eligibility registry, not by
  staff permissions — and are disabled (503) until a provider is fully
  configured. See [participation.md](participation.md).

## Web surfaces

Navigation mirrors the same grants (`participationManagementEntries` in
`apps/web/src/lib/navigation.ts`): the review board needs
`participation:review`, the results board needs
`participation:manage` or `participation:publish`, and assembly
management needs `assembly:manage`. Hiding a link is a convenience only;
each page and each API route re-checks the permission.
