# Participation and assembly

The participation service (`apps/participation`, port 4008) is the bounded
context for participatory budgeting and municipal assembly records. It owns
budget cycles, citizen proposals and their technical evaluation, the ballot
infrastructure, result allocation, and assembly meetings, agenda items,
motions and aggregate voting records. Staff pages are served by `apps/web`
through BFF proxies; the service is the authority.

## Limitations — read first

- **Public digital voting is DISABLED until an operator configures a real
  citizen identity provider.** With no configuration every ballot endpoint
  fails closed (503 `voting_unavailable`, `votingEnabled: false`,
  `identityMode: "none"`). Configuring a generic OIDC provider (see
  [Voter identity boundary](#voter-identity-boundary)) enables the
  sign-in-first voting journey end-to-end. **Enabling a provider does not
  certify the legal validity of any vote**: legal responsibility for the
  vote remains with the operator and their jurisdiction, and the product
  makes no such claim.
- **The eligibility claim must arrive in the `id_token` (v1).** The login
  flow makes no userinfo call in this phase; a provider that only exposes
  the configured claim through userinfo cannot be used until a userinfo
  step exists.
- **Roll loading is API-only in this phase.** Staff load the per-cycle
  eligibility roll through the authenticated import API (an integrator
  script); there is no staff upload UI this phase.
- **The fixture identity provider must never run in production.**
  `PARTICIPATION_ALLOW_FIXTURE_IDENTITY=true` is a startup error when
  `NODE_ENV=production`; it exists only so development and tests can
  exercise the ballot path.
- **Assembly voting is an official record, not a digital vote.** A
  `assembly_voting_records` row is the aggregate outcome staff record
  after a meeting (approved/rejected/abstained with totals). There is no
  per-member roll-call table and the product never conducts a vote.
- **Ballot receipts are deleted by a worker job.** The worker's retention
  sweep deletes `ballot_receipts` rows older than the configured window
  (default 90 days); ballots and the voter registry are retained (see
  [Retention](#retention)).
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
| `007_voter_eligibility.sql` | `voter_eligibility` (per-cycle eligibility registry; HMACs only) |
| `008_receipt_retention.sql` | `participation_retention_tenant_ids(integer)` (tenant enumeration for the receipt retention sweep) |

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

## Voter identity boundary

`VoterIdentityProvider.verify(assertion, cycleId, expectedNonce?)` proves
who the citizen is and extracts the eligibility key; the service — never
the provider — decides whether that key may vote in the cycle. Two
implementations exist:

- `OidcVoterIdentityProvider`: verifies a signed `id_token` against the
  configured issuer, audience and JWKS, rejects a token whose `nonce`
  claim differs from the login state's nonce (when one is supplied), and
  extracts the configured eligibility claim
  (`PARTICIPATION_VOTER_ELIGIBILITY_CLAIM`, default `sub`). The claim
  must be a non-empty string in the `id_token` after normalization, else
  the assertion is unauthorized. There is no userinfo call in v1.
- `FixtureVoterIdentityProvider` (`fixture:<subject>`): development and
  tests only; a subject beginning with `ineligible` exercises the
  rejection path. Enabling it in production is a startup error.

One configured issuer per deployment; there are no citizen accounts,
profiles or sessions — authentication exists only to obtain a single-use
voting nonce (TTL 300 s).

### Login flow sequence

The browser journey is **sign-in first, select after**: the ballot form
stays disabled until a nonce is present, and selections are not preserved
across the IdP redirect.

1. **Web voting section → BFF.** When `GET /cycles/:id/voting` reports
   `identityMode: "oidc"` and voting is open, the citizen clicks sign-in;
   the web BFF (`GET /api/voter/login?cycleId=<uuid>` on the tenant host)
   302-redirects to the participation service's
   `GET /public/voter/login`, preserving the tenant host.
2. **Login initiation.** `GET /public/voter/login?cycleId&returnTo`
   resolves the tenant fail-closed from the verified host, requires the
   cycle to exist for that tenant and be in `voting`, and accepts
   `returnTo` only when its protocol+hostname matches the resolved
   tenant host (open-redirect protection; any fragment is dropped). It
   stores a single-use login state record in Redis
   (`participation:voter-login:{state}`, TTL 300 s, consumed atomically
   with `GETDEL`): `{ tenantId, cycleId, returnOrigin, returnTo,
   codeVerifier, nonce }`. It then 302-redirects to the IdP authorize URL
   (`response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`,
   `nonce`, PKCE S256 `code_challenge`).
3. **IdP authentication.** The citizen authenticates at the configured
   IdP, which redirects to the single configured callback
   (`PARTICIPATION_VOTER_REDIRECT_URI`).
4. **Callback.** `GET /voter/callback?code&state` first enforces the
   per-IP callback quota (an over-limit arrival keeps its state
   unspent), then consumes the state record atomically — tenant, cycle
   and destination come only from that record, never from query
   parameters or the callback host. Unknown, expired or replayed state
   ends in the generic error redirect (`/#voting=error`) before the
   record is known.
5. **Code exchange and verification.** The service exchanges the code
   server-side at the configured token endpoint (form POST, Basic client
   authentication, PKCE `code_verifier`) and verifies the returned
   `id_token` with the OIDC provider (issuer/audience/JWKS, `nonce` claim
   must match the state nonce). The browser never holds the code beyond
   the callback query, the `id_token`, or any client secret.
6. **Eligibility registry check.** The service normalizes and
   HMAC-hashes the eligibility key (see
   [Eligibility registry](#eligibility-registry)) and checks
   `voter_eligibility` for `(tenant_id, cycle_id, key_hash)`. No row →
   not eligible (fail closed on an empty registry).
7. **Nonce issuance and return.** On success the service issues the
   existing single-use voting nonce (Redis, TTL 300 s, bound to tenant,
   cycle and the eligibility-key HMAC in `subjectHash`) and 302-redirects
   to the stored `returnTo` with `#voterNonce=…` in the fragment — never
   sent to a server, so never in access logs; the web page reads it and
   clears it from the URL with `history.replaceState`. Ineligible →
   `#voting=denied`; any other failure → `#voting=error`. No error ever
   echoes IdP responses, codes or tokens, and nothing
   citizen-identifying is logged.
8. **Ballot.** `POST /cycles/:id/ballots` consumes the nonce atomically
   (`GETDEL`, so concurrent redemption cannot both succeed) before the
   transaction, requires the cycle to be in `voting`, unique choices
   within `ballot_limit` (default 5, max 20), and every choice a
   published proposal of that cycle.

`POST /voter/assertion` stays for the fixture path and direct
non-browser clients; both paths funnel into the same
eligibility-checked nonce issuance. In fixture mode the registry is
skipped and the `ineligible`-prefix rule applies; the fixture can never
exist in production.

Citizen identity endpoint budgets (per tenant+IP per minute, plus a
per-tenant ceiling across IPs where the tenant is known before acting;
the callback is per-IP only): login 30 / tenant 300, assertion 120 /
tenant 600, callback 60. Unlike anonymous proposals these endpoints fail
closed when the limiter is unavailable (503) — a citizen proof is never
minted on an uncounted request — and over-limit answers 429 before any
state or database write.

**Identity separation**: `voter_registry` holds one row per
`(cycle_id, subject_hash)`, where `subject_hash` is the peppered HMAC of
the eligibility key (column names unchanged) — the unique primary key is
the duplicate prevention, enforced by the database under concurrency, so
one roll entry casts at most one ballot even across two IdP subjects
with the same eligibility identifier. `ballots` holds only the choices;
nothing links a ballot to a registry row or a voter. The voter receives
a receipt hash once; `ballot_receipts` stores the hash and cycle only,
never the choices. No voter-flow realtime events exist: private citizen
actions are not broadcast, even as hints.

`GET /cycles/:id/voting` reports the server-derived `votingEnabled`
(provider configured **and** cycle in `voting`) and `identityMode`
(`"oidc" | "fixture" | "none"`); the browser never reads environment
configuration.

### Eligibility registry

- Table `voter_eligibility (id, tenant_id, cycle_id, key_hash, batch_id,
  created_at)` with `UNIQUE (tenant_id, cycle_id, key_hash)`, a composite
  FK `(cycle_id, tenant_id)` → `budget_cycles`, and RLS ENABLE+FORCE with
  the standard tenant policy (migration 007).
- **Import API** (API-only this phase; no staff UI):
  `POST /participation/cycles/:id/eligibility/imports`
  (`participation:manage`) accepts `{ identifiers: string[] }` (1–5,000
  identifiers, each 1–200 characters). Identifiers are normalized and
  HMAC-hashed server-side before anything is persisted — raw identifiers
  exist only in the request body and are never stored or logged — and
  inserted with `ON CONFLICT DO NOTHING`. The response is
  `{ batchId, inserted, duplicates }` (201). Any existing cycle state is
  importable (draft through voting); unknown and foreign cycles answer
  the same 404. A missing pepper fails closed (503).
- **Summary**: `GET /participation/cycles/:id/eligibility`
  (`participation:read`) returns counts per cycle/batch only — never
  identifiers or hashes.
- Each import emits one transactional outbox/audit event
  `participation.eligibility.imported` carrying tenant, cycle, batch id
  and counts only.

### Hashing and pepper rules

- The stored key is the hex HMAC-SHA256 of `` `${claim}:${normalized}` ``
  under `PARTICIPATION_VOTER_HASH_PEPPER`, where normalization is:
  `nif` → digits only, `email` → trim + lowercase, otherwise trim.
  `PARTICIPATION_VOTER_ELIGIBILITY_CLAIM` is configurable (default
  `sub`), but the documented and tested primary path is `nif`.
- The pepper is a **static per-deployment secret**. Rotating it
  invalidates every imported eligibility hash and every
  duplicate-prevention row, and raw identifiers cannot be re-derived
  from the hashes: **rotation means re-importing the roll, is only safe
  between cycles (pre-launch), and must never happen mid-cycle.**
  Switching fixture→OIDC mid-cycle in a live environment is likewise
  forbidden operationally.
- **Partial configuration is a startup error, never a silent
  fallback.** If any voter OIDC setting (issuer, audience, JWKS URL,
  auth URL, token URL, client id, client secret, redirect URI, pepper)
  is set, the factory refuses to start and names every missing
  environment key. Only a completely unset configuration leaves voting
  disabled (provider `null`, 503, `votingEnabled: false`).

### Retention

Ballots and the voter registry are retained for the cycle's history
(duplicate prevention and audit). `ballot_receipts` rows older than
`PARTICIPATION_RECEIPTS_RETENTION_DAYS` (default 90) are deleted by the
worker's retention sweep (see [Retention job](#retention-job) below).

### Configuration

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `PARTICIPATION_ALLOW_FIXTURE_IDENTITY` | No | `false` | Development fixture provider; a startup error in production |
| `PARTICIPATION_VOTER_ISSUER` | OIDC mode | — | IdP issuer identifier checked on the `id_token` |
| `PARTICIPATION_VOTER_AUDIENCE` | OIDC mode | — | Expected `aud` claim (the client id at a typical IdP) |
| `PARTICIPATION_VOTER_JWKS_URL` | OIDC mode | — | JWKS endpoint for `id_token` verification |
| `PARTICIPATION_VOTER_AUTH_URL` | OIDC mode | — | Authorization endpoint for the login redirect |
| `PARTICIPATION_VOTER_TOKEN_URL` | OIDC mode | — | Token endpoint for the server-side code exchange |
| `PARTICIPATION_VOTER_CLIENT_ID` | OIDC mode | — | Public client identifier registered at the IdP |
| `PARTICIPATION_VOTER_CLIENT_SECRET` | OIDC mode | — | Client secret; used only server-side in the code exchange |
| `PARTICIPATION_VOTER_REDIRECT_URI` | OIDC mode | — | Single platform callback: `<participation URL>/voter/callback` |
| `PARTICIPATION_VOTER_SCOPES` | No | `openid` | Requested scopes; the eligibility claim must arrive in the `id_token` (v1, no userinfo) |
| `PARTICIPATION_VOTER_ELIGIBILITY_CLAIM` | No | `sub` | Claim carrying the eligibility identifier; documented CMD example: `nif` |
| `PARTICIPATION_VOTER_HASH_PEPPER` | OIDC mode | — | Static HMAC pepper for eligibility identifiers (see pepper rules) |
| `PARTICIPATION_DATABASE_URL` (worker) | Worker | — | Participation pool for the retention sweep (`civitas_app`) |
| `PARTICIPATION_RECEIPTS_RETENTION_DAYS` (worker) | No | `90` | Receipt retention window |
| `PARTICIPATION_RETENTION_INTERVAL_MS` (worker) | No | `86400000` | Retention sweep interval (daily) |

#### Example: Chave Móvel Digital (autenticacao.gov.pt)

The expected first production deployment is Chave Móvel Digital via
autenticacao.gov.pt, configured generically — no endpoint is hardcoded in
code. **Example only: take the issuer, JWKS, authorization and token
endpoints and the scopes from the IdP's published metadata at deploy
time, register the redirect URI below at the IdP, and verify the
configuration before production.** Nothing below is asserted as the
IdP's production value.

```bash
# EXAMPLE — verify every value against the IdP's published metadata.
PARTICIPATION_VOTER_ISSUER=https://www.autenticacao.gov.pt
PARTICIPATION_VOTER_JWKS_URL=https://www.autenticacao.gov.pt/example/jwks
PARTICIPATION_VOTER_AUTH_URL=https://www.autenticacao.gov.pt/example/authorize
PARTICIPATION_VOTER_TOKEN_URL=https://www.autenticacao.gov.pt/example/token
PARTICIPATION_VOTER_AUDIENCE=<client-id-as-issued-by-the-idp>
PARTICIPATION_VOTER_CLIENT_ID=<client-id-as-issued-by-the-idp>
PARTICIPATION_VOTER_CLIENT_SECRET=<secret-as-issued-by-the-idp>
PARTICIPATION_VOTER_REDIRECT_URI=https://<participation-host>/voter/callback
# openid plus the attribute scope the IdP publishes for the NIF attribute:
PARTICIPATION_VOTER_SCOPES=openid <idp-published-nif-attribute-scope>
PARTICIPATION_VOTER_ELIGIBILITY_CLAIM=nif
PARTICIPATION_VOTER_HASH_PEPPER=<long-random-static-secret>
```

### Retention job

The worker (`apps/worker`) runs the receipt retention sweep on
`PARTICIPATION_RETENTION_INTERVAL_MS` (default daily), starting at
worker startup and stopping on shutdown; a failed run is logged and
retried on the next tick. Tenant enumeration goes through the narrow
`participation_retention_tenant_ids(retention_days)` function (migration
008, `SECURITY DEFINER`, granted to `civitas_app` only), which returns
tenant ids with due receipts and nothing else — the application never
bypasses RLS. Each tenant's deletion then runs inside that tenant's own
`withTenantTransaction` as `civitas_app`:
`DELETE FROM ballot_receipts WHERE created_at < now() - retention_days`.
Ballots and `voter_registry` are never touched, and the sweep is
idempotent (a second run deletes 0).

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
| `participation.eligibility.imported` | eligibility roll batch imported (tenant/cycle/batch/counts only; no identifiers) |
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
