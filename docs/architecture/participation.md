# Participation and assembly

The participation service (`apps/participation`, port 4008) is the bounded
context for participatory budgeting and municipal assembly records. It owns
budget cycles, citizen proposals and their technical evaluation, the
(inhibited) ballot infrastructure, result allocation, and assembly
meetings, agenda items, motions and aggregate voting records. Staff pages
are served by `apps/web` through BFF proxies; the service is the authority.

## Limitations — read first

- **Public digital voting is DISABLED.** No verified citizen identity
  provider exists in the platform, so every ballot endpoint fails closed
  (503 `voting_unavailable`, `votingEnabled: false`). No legal digital
  voting is claimed or conducted by this product. The ballot tables,
  nonce store and allocation code exist and are tested, but only behind a
  provider that is not configured in production.
- **The fixture identity provider must never run in production.**
  `PARTICIPATION_ALLOW_FIXTURE_IDENTITY=true` is a startup error when
  `NODE_ENV=production`; it exists only so development and tests can
  exercise the ballot path.
- **Assembly voting is an official record, not a digital vote.** A
  `assembly_voting_records` row is the aggregate outcome staff record
  after a meeting (approved/rejected/abstained with totals). There is no
  per-member roll-call table and the product never conducts a vote.
- **Ballot receipts have no deletion job yet.** Policy: `ballot_receipts`
  rows are deleted after 90 days. Nothing runs that deletion today; the
  table is retention-only until a job exists, so treat the 90-day window
  as documented policy, not an enforced guarantee.
- **51 of the 53 web catalogs are machine translations** awaiting native
  review (see [testing.md](../operations/testing.md)); `en-GB` is the
  source and `pt-PT` is hand-written.
- **Currency is EUR.** Money is stored as integer cents and formatted
  with `formatCurrency` (`apps/web/src/lib/format.ts`), which hard-codes
  EUR. A tenant outside the euro area needs a currency setting first.

## Ownership and boundary

- One PostgreSQL database per service: `civitas_participation` (test:
  `civitas_participation_test`), owned by `civitas_migrator`, accessed by
  `civitas_app`, relayed by `civitas_relay`. No PostGIS: proposal
  geometry is a validated lon/lat pair, not a spatial column.
- Cross-context data stays behind APIs: proposal documents are linked by
  document id only and resolved through the documents service; the public
  assembly projection resolves a minutes document id through the
  documents public route and never exposes the id itself.
- Tenant identity comes only from the authenticated principal (staff
  routes, `requirePrincipal(..., permission)`) or from the verified host
  (public routes, `requireHostTenant`). Unknown, suspended or
  unresolvable hosts fail closed with the same 404; a browser-supplied
  tenant id is never read.

## Database, RLS and outbox

Migrations (`apps/participation/migrations/`):

| File | Tables |
|---|---|
| `001_init.sql` | `outbox` (relay policies for `civitas_relay`) |
| `002_cycles.sql` | `budget_cycles` |
| `003_proposals.sql` | `proposals`, `proposal_counters` |
| `004_assessments.sql` | `proposal_assessments`, `proposal_revisions`, `proposal_documents` (append-only triggers) |
| `005_voting.sql` | `voter_registry`, `ballots`, `ballot_receipts`, `result_snapshots`, `budget_cycles.ballot_limit` |
| `006_assembly.sql` | `assembly_meetings`, `assembly_agenda_items`, `assembly_motions`, `assembly_motion_versions`, `assembly_voting_records` |

- Every tenant table has `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL
  SECURITY` and one isolation policy keyed on
  `current_setting('app.tenant_id')`; queries run inside
  `withTenantTransaction`. Cross-tenant reads return 404, never another
  tenant's row.
- Composite foreign keys on `(id, tenant_id)` make it structurally
  impossible for a child row (proposal, assessment, ballot, motion,
  voting record) to reference another tenant's parent.
- Append-only tables (`proposal_assessments`, `proposal_revisions`,
  `proposal_documents`, `assembly_motion_versions`) abort `UPDATE`/
  `DELETE` at the database level via `reject_append_only_mutation()`.
- Events are written to the transactional outbox in the same transaction
  as the mutation (`insertParticipationEvent`), in the canonical envelope
  (`schemaVersion: 1`). Event `data` carries identifiers and outcomes
  only: no proposal or motion text, no internal notes, no ballot or voter
  data. The worker's participation relay
  (`PARTICIPATION_RELAY_DATABASE_URL`, `civitas_relay` pool) publishes to
  NATS JetStream; the audit consumer projects `participation.*` events
  idempotently, and the realtime mapping forwards them to the
  `participation` topic (see below).

## Budget cycle lifecycle

Statuses: `draft → submission → review → voting → closed → published`,
plus `cancel` to `closed` from any pre-voting state. Transitions are
`publish`, `close_submission`, `open_voting`, `close_voting`,
`publish_results`, `cancel`, defined once in
`packages/contracts/src/participation.ts` and revalidated server-side on
every call (optimistic `version` required).

Windows are validated in the request schema, in `validateCycleWindow`,
and again by database `CHECK`s: proposal bounds fit the budget and dates
are strictly ordered
(`submissionOpens < submissionCloses <= reviewCloses < votingOpens <
votingCloses`). `draft` is staff-only; the public projection
(`/public/participation/cycles`) lists only non-draft cycles and carries
scheduling/budget fields only — never author, version or staff fields.

## Proposal lifecycle and moderation

- **Anonymous submission** (`POST /public/proposals`, host-resolved
  tenant): no citizen identity exists; the row is written under the
  system actor with status `submitted`. The cycle must belong to the
  host tenant and be in `submission`. References (`PB-<year>-<n>`) come
  from a per-tenant counter incremented in the submitting transaction.
  Two Redis quotas bound the endpoint before any write:
  `PUBLIC_PROPOSAL_RATE_LIMIT_PER_MINUTE` (default 10, per tenant+IP) and
  `PUBLIC_PROPOSAL_GLOBAL_RATE_LIMIT_PER_MINUTE` (default 120, per tenant
  across all IPs, so rotated forwarded addresses cannot bypass it).
- **Moderation**: `submitted → under_review → needs_info → (resume)`;
  decisions are final (`approved`/`rejected`); only an approved proposal
  can become `published`, and `published` is the only status that crosses
  the public boundary (`GET /public/proposals`). A published proposal can
  no longer be edited. Every move requires a reason field and the
  expected `version`.
- Rejected, draft and internal-note content never reaches a public page
  or a realtime hint.

## Technical evaluation board

Staff assessments are append-only rows (`feasibility`: feasible /
conditional / infeasible; `eligibility`: eligible / ineligible; optional
technical cost estimate; internal notes; `decision`: approve / reject /
request_info; assessor id). Assessor identity and internal notes are
staff-projection only. Staff edits append the superseded text to
`proposal_revisions` in the same transaction, so the citizen's original
is always recoverable. Document links store only the document id.

## Voter identity boundary (voting is disabled)

`VoterIdentityProvider.verify(assertion, cycleId)` returns the subject
and eligibility; the service decides whether the subject may vote in the
cycle. Two implementations exist:

- `OidcVoterIdentityProvider`: verifies a signed citizen assertion
  against configured issuer, audience and JWKS
  (`PARTICIPATION_VOTER_ISSUER`, `PARTICIPATION_VOTER_AUDIENCE`,
  `PARTICIPATION_VOTER_JWKS_URL`). All three are required; with none
  configured the factory returns `null` and every ballot endpoint answers
  503. **No production deployment configures a real provider today.**
- `FixtureVoterIdentityProvider` (`fixture:<subject>`): development and
  tests only. Enabling it in production is a startup error.

Protocol when a provider exists:

1. `POST /voter/assertion` verifies the assertion, checks eligibility
   for an open voting cycle of the host tenant, stores a single-use
   nonce in Redis (TTL 300 s, keyed to tenant, cycle and subject hash)
   and returns `{ nonce, expiresAt }` with `cache-control: no-store`.
2. `POST /cycles/:id/ballots` consumes the nonce atomically (`GETDEL`,
   so concurrent redemption cannot both succeed), requires the cycle to
   be in `voting`, unique choices within `ballot_limit` (default 5,
   max 20), every choice a published proposal of that cycle.
3. **Identity separation**: `voter_registry` holds one row per
   `(cycle_id, subject_hash)` — the unique primary key is the duplicate
   prevention, enforced by the database under concurrency. `ballots`
   holds only the choices; nothing links a ballot to a registry row or a
   voter. The voter receives a receipt hash once; `ballot_receipts`
   stores the hash and cycle only, never the choices.
4. `GET /cycles/:id/voting` reports the server-derived `votingEnabled`
   (provider configured **and** cycle in `voting`); the browser never
   reads environment configuration.

Retention: ballots and the voter registry are retained for the cycle's
history (duplicate prevention and audit). Receipts expire after 90 days
**by policy**; no deletion job exists yet (see Limitations).

## Allocation and results

- Allocation is computed **server-side only**, once, in
  `allocateBudget` (`packages/contracts/src/participation.ts`), from the
  retained ballots and the published proposals. The effective cost of a
  proposal is its latest assessment cost when present, otherwise the
  citizen's estimate; a missing cost can never be funded.
- **Greedy rule**: order by votes (desc), then lowest cost, then earliest
  submission, then public reference, then proposal id. Walk the order,
  funding each proposal whose cost fits the remaining budget and skipping
  (not stopping at) ones that do not fit; cheaper later proposals may
  still be funded. The total never exceeds the cycle budget; money is
  integer cents. The tally is ordered separately by proposal id.
- `POST /participation/cycles/:id/results` stores a `result_snapshots`
  payload (ballot count, tally, budget, total, allocation entries — no
  voter or ballot detail). Versions are optimistic: the cycle version is
  consumed only when a new snapshot is stored. Publishing
  (`.../results/publish`, cycle `closed → published`) makes the stored
  snapshot authoritative; the staff recompute endpoint
  (`.../results/recompute`) must reproduce it exactly or fail closed
  with a conflict — a published result is never silently replaced.
- The public projection (`GET /public/participation/cycles/:id/results`)
  answers only for a published cycle of the host tenant.

## Assembly model

Meetings (`draft → scheduled → published → completed → archived`;
public statuses are the last three), agenda items (explicit `position`;
`pending → discussed → decided`, or `withdrawn`), and motions
(`draft → submitted → approved/rejected/withdrawn`) with append-only text
versions: amending a motion inserts the next version row, never rewrites
history. An agenda item may link a participation proposal of the same
tenant.

`assembly_voting_records` holds **one official aggregate record per
motion** (unique `(tenant_id, motion_id)`): outcome
(approved/rejected/abstained) and the totals `votes_for`,
`votes_against`, `abstentions`, recorded by staff and publishable.
**It is a record of a vote taken elsewhere, never a per-member roll-call
and never a digital vote conducted by the product** — there is
deliberately no member-level table.

Minutes are a documents-service document id; the staff projection shows
it, and the public projection resolves it through the documents public
route for the host tenant, failing closed to no link (the id itself is
never projected to citizens).

## Realtime, events and audit

| Event type | Meaning |
|---|---|
| `participation.cycle.published` | cycle opened for submission |
| `participation.proposal.submitted` | anonymous proposal received (staff hint; no citizen text) |
| `participation.proposal.approved` / `.rejected` | moderation decision |
| `participation.voting.opened` / `.closed` | voting window transitions |
| `participation.results.published` | results snapshot published |
| `participation.meeting.published` | assembly meeting published |
| `participation.resolution.recorded` | aggregate voting record recorded |

The worker relay publishes these to NATS; the audit consumer projects
them (source `participation`) and maps `participation.*` to the
`participation` realtime topic. The gateway requires
`participation:read` for that topic
(`TOPIC_PERMISSIONS` in `packages/contracts/src/realtime.ts`); hints
carry identifiers/outcomes only and clients refetch through authorized
APIs. Anonymous/public-map connections are never subscribed to it.

## Tenant isolation guarantees

- RLS `FORCE` on every tenant table + tenant transactions; composite
  `(id, tenant_id)` foreign keys; queries also filter by tenant.
- Staff tenant from the verified token principal; public tenant from the
  verified host. Unknown/suspended hosts, cross-tenant ids and
  cross-tenant references all fail with 404 (visibility), never data.
- Every write route authorizes with `requirePrincipal(..., permission)`
  before any id is trusted; navigation visibility is never the gate.
- Public projections are allow-listed schemas: drafts, internal notes,
  assessor identity, rejected proposals, ballots, voter hashes and
  registry rows have no route to a public page or realtime hint.
