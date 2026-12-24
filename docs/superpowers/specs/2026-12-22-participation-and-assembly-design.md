# Participation: participatory budgeting and assembly records

Date: 2026-12-22
Status: draft for approval
Scope: new `apps/participation`, `apps/worker`, `apps/realtime`, `apps/web`, contracts, migrations, docs, tests.

## Intent

Civitas has operational modules but no civic-participation surface. This phase adds the two connected capabilities the roadmap names: participatory budgeting (cycles, citizen proposals, technical evaluation, secure voting infrastructure, results) and municipal assembly records (meetings, agendas, motions, recorded outcomes). Citizens discover and follow participation; staff administer it. Voting identity is not available yet, so public ballot submission stays disabled rather than shipping an insecure vote.

## Goals

- A dedicated participation service with its own database, RLS, outbox and realtime topic.
- Full participatory-budgeting lifecycle with server-validated transitions, dates and budget configuration.
- Anonymous moderated citizen proposal submission (documents attached by staff), public list + map discovery, technical evaluation with a full audit trail, and deterministic result allocation.
- A replaceable verified-voter provider boundary with ballot secrecy, duplicate prevention, replay protection and reproducible tallies; public ballots disabled until a verified identity provider exists.
- Assembly meetings with agendas, motions, amendments and aggregate voting records (official outcome recording, not digital voting).
- Granular participation/assembly permissions, tenant isolation tests, realtime hints, audit events, 53-catalog parity, Civic Record interfaces.

## Non-goals

- Integrating Chave Móvel Digital or any real OIDC citizen provider (boundary only).
- Legally authoritative digital voting or individual roll-call records (no membership/disclosure policy exists).
- Citizen accounts, comments or identity.
- Changing incidents or events tables.
- Document upload by anonymous citizens.

## Anti-goals

- Anonymous voting, IP/cookie/email-based one-person-one-vote, or a dev identity provider accepted in production.
- Claiming legal validity, verified voter identity or official digital voting without evidence.
- Exposing unpublished proposals, internal assessment notes or ballots.
- Trusting a browser-supplied tenant id.

## Architecture decisions

### Service boundary

**New `apps/participation`** (port 4008), database `civitas_participation` (+ `_test`), its own migrations, RLS with `withTenantTransaction`, transactional outbox, `civitas_relay` grants, and a worker relay pool. Rationale: a distinct lifecycle (cycles, proposals, ballots), privacy and integrity requirements, its own permissions and its own audit vocabulary. Participation data does not go into incidents or events. The service follows `apps/content`'s skeleton exactly.

### Permissions

Add `participation:read`, `participation:manage`, `participation:review`, `participation:publish`, `assembly:manage` to `PERMISSIONS`. Proposed role mapping: `tenant_admin` all five; `operator` read + review; `viewer` read. `assembly:manage` is tenant-admin only because elected assembly membership is not modelled. Every write route calls `requirePrincipal(..., permission)`; navigation is never the gate.

### Verified voter boundary (voting disabled by default)

`VoterIdentityProvider` interface in the participation service:
`verify(assertion: string, cycleId: string): Promise<{ subject: string; eligible: boolean }>`
plus a nonce store (Redis, single use, short TTL) for replay protection.
- Production `OidcVoterIdentityProvider` verifies a signed assertion against configured issuer/audience/JWKS. With no configuration it throws `VOTING_UNAVAILABLE` and every ballot endpoint answers 503.
- `FixtureVoterIdentityProvider` exists only when `PARTICIPATION_ALLOW_FIXTURE_IDENTITY=true` **and** `NODE_ENV !== "production"`; startup refuses the flag in production.
- Ballot tables: `voter_registry(cycle_id, subject_hash, unique)` and `ballots(id, cycle_id, choices jsonb, cast_at)` with **no** link between them; `castBallot` writes the registry row (unique constraint = duplicate prevention) and the ballot in one transaction, so concurrency cannot double-vote. A separate `ballot_receipts` row stores only a receipt hash for the voter, never the choices.
- Results are aggregated server-side in a deterministic query (ordered by proposal id), recomputable from ballots, and published only through `participation:publish`.
- Public ballot submission is disabled in the UI and API until a real provider is configured; the whole flow is tested with the fixture provider.
- Retention: ballots are deleted after results publication (aggregates kept); policy documented.

### Selection rule

Greedy by votes descending, then lowest estimated cost, then earliest submission, then public reference; select while the cumulative cost is ≤ the cycle budget. Implemented once in a pure function in `@civitas/contracts` (unit-tested for ties, exact budget, empty), executed server-side on publication, and stored as a result snapshot. The frontend never computes allocation.

### Proposal model

`proposals`: id, tenant, cycle, reference (`PB-<year>-<sequence>`), title, description, category, estimated_cost_cents, geometry point (nullable), status (`submitted`, `under_review`, `needs_info`, `approved`, `rejected`, `published`), public visibility derived from status, submitted_at, version, created_by. Internal assessments live in `proposal_assessments` (feasibility, eligibility, internal notes, estimated cost, decision, actor, created_at). Staff attach existing document ids in `proposal_documents` (no cross-DB FK; the web resolves them through the documents service with the staff token). Public projection excludes internal notes, rejected/unpublished proposals and assessor identities.

Anonymous submission: `POST /public/proposals` host-resolved, rate-limited per tenant+IP, honeypot, creates a `submitted` proposal under the system actor. Staff triage in the management board.

### Assembly model

`assembly_meetings`: title, description, type (ordinary, extraordinary, council), starts_at, location, status (`draft`, `scheduled`, `published`, `completed`, `archived`), minutes_document_id nullable, published_at, version.
`assembly_agenda_items`: meeting, position, title, description, related proposal nullable, motion text, status.
`assembly_motions`: agenda item, text, status (`draft`, `submitted`, `approved`, `rejected`, `withdrawn`), decision text, amendment history kept as new versions (append-only `assembly_motion_versions`).
`assembly_voting_records`: motion, outcome (`approved`, `rejected`, `abstained`), votes_for, votes_against, abstentions, recorded_at, published_at. Aggregate counts only - no per-member roll-call, because no membership or disclosure policy exists. Staff record official outcomes; the product never claims to conduct a digital vote.

### Realtime and audit

Topic `participation` (permission `participation:read`). Outbox events: `participation.cycle.published`, `participation.proposal.submitted`, `participation.proposal.approved`, `participation.proposal.rejected`, `participation.voting.opened`, `participation.voting.closed`, `participation.results.published`, `participation.meeting.published`, `participation.resolution.recorded`. The worker relays and the realtime gateway sends hints only; no ballot, voter or assessment data is ever broadcast.

### Web surfaces

Public (Read mode): `/participation`, `/participation/[cycle]`, `/proposals/[id]`, `/assemblies`, `/assemblies/[id]`.
Operational (Operate): `/participation/manage` (cycles), `/participation/review` (assessment board), `/participation/results` (allocation/publication), `/assemblies/manage`, `/assemblies/[id]/manage` (agenda, motions, records).
Civic Record shell and primitives throughout; proposal map uses the existing MapLibre component pattern.

### Internationalisation

New domain vocabularies in `domain-labels.ts`: `proposalCategory`, `proposalStatus`, `cycleStatus`, `meetingType`, `meetingStatus`, `motionStatus`, `voteOutcome`. All copy in the 53 catalogs (en-GB source, hand-written pt-PT, 51 machine drafts).

## Constraints

- Tenant from session/host only; unknown and suspended hosts rejected.
- No PII from anonymous submissions beyond the free text the citizen writes (staff-only until publication).
- Optimistic concurrency on editable records; server-validated state machines.
- Bounded queries and indexes on (tenant, cycle/status), no heavy aggregation on request paths (results computed on publication and via an explicit recompute endpoint).
- Existing modules untouched except navigation and the CI rate-limit fix.

## Verification

- Unit: cycle transitions, date/budget validation, selection with ties and exact budget, eligibility, duplicate vote, aggregation determinism, permission evaluation, contract validation, public projection sanitization.
- Integration: full proposal lifecycle, moderation, cross-tenant isolation and RLS, budget boundaries, invalid ballots, duplicate/concurrent votes, ballot privacy (no link), assembly and motion lifecycle, audit persistence, outbox idempotency.
- Playwright: cycle discovery, proposal submission, staff review and publication, public portal + map, unauthorized staff, cross-tenant denial, assembly publication, motion/voting-record management, no internal data public, responsive/RTL. Digital ballots only with the fixture provider.
- Gates: `npm ci`, typecheck, lint, `npm test`, production build, full Playwright, terminology check, fresh-database migrations and existing-volume compatibility.

## Resolutions after the builder check

Recorded as builder calls unless marked owner-decided; correct any of them.

**Owner-decided:** ballot method is **approval with a limit** (default 5, configurable per cycle). `ballots.choices` is an ordered array of unique published-proposal ids, length 1..limit, all belonging to the cycle. Each approval counts as one vote for allocation.

**Cycle model:** `budget_cycles(id, tenant_id, name, description, year, budget_cents, min_proposal_cents, max_proposal_cents, submission_opens_at, submission_closes_at, review_closes_at, voting_opens_at, voting_closes_at, status, version, created_by, timestamps)`. Statuses and allowed transitions: `draft → submission` (publish), `submission → review` (close submissions), `review → voting` (open voting), `voting → closed` (close voting), `closed → published` (publish results), and `→ closed` from any pre-voting state (cancel). Dates are validated on every transition: ordered, voting after review, submission window non-empty, `min ≤ max ≤ budget`. The cycle is publicly visible only when status is `submission`, `review`, `voting`, `closed` or `published`; `draft` is staff-only.

**Voter protocol:** `POST /voter/assertion` (body `{ assertion }`) verifies with the configured provider, checks eligibility for an open voting cycle, stores a single-use nonce in Redis (TTL 5 min) and returns `{ nonce, expiresAt }`. `POST /cycles/:id/ballots` requires `{ nonce, choices }`; the nonce is consumed atomically before the transaction. `GET /cycles/:id/voting` returns the server-derived `votingEnabled` (provider configured and cycle in voting) plus the ballot limit; the browser never reads env. A receipt hash is returned to the voter once; `ballot_receipts` stores only that hash and the cycle, never the choices, and is deleted after 90 days.

**Retention and recomputation:** ballots carry no identity and are retained for the cycle's history; `voter_registry` (cycle, subject hash) is retained for duplicate prevention and audit; receipts expire after 90 days. The published result snapshot is authoritative, and a staff-only recompute endpoint is allowed because ballots are retained - it must reproduce the snapshot exactly or fail closed.

**Proposal revisions:** staff edits never overwrite the citizen's original text. `proposal_revisions` is append-only (title, description, cost, category, editor, reason); the public page shows the latest published revision with a "revised by the municipality" marker. `needs_info` is an internal triage state (documents pending, assessment pending), not a citizen notification, because anonymous submitters have no contact channel; the original remains auditable.

**Assembly visibility:** a meeting is public only when its status is `published`, `completed` or `archived`; its agenda items and motions become public with the meeting. A voting record is public only when its own `published_at` is set, independently of the meeting. Minutes link only to public documents. Draft meetings, motions and records are staff-only.

**Permission matrix:** `participation:manage` for cycle configuration, proposal edits and document links; `participation:review` for assessments and status moves submitted→approved/rejected; `participation:publish` for publishing proposals, cycles and results; `assembly:manage` for every assembly write. Operators may review but not take final decisions unless granted publish. Route-level tests pin each.

**Other defaults:** unique `(cycle_id, subject_hash)` on the voter registry; allocation uses the assessment cost when present, else the proposal's estimated cost; the greedy pass skips a non-fitting proposal and continues in order; every tenant-owned table carries `tenant_id` with composite FKs; assessments are append-only rows; public pages have no realtime topic (hints are staff-only); public documents link only through the documents service's public route; existing volumes get a documented psql provisioning snippet; the app skeleton copies `apps/content` for routing and `apps/documents` for outbox/relay; proposal categories are `mobility, environment, education, culture, social, urbanism, health, other`; only `published` proposals are public; the status graph is `submitted → under_review ↔ needs_info → approved | rejected → published`.

**CI quota fix:** the E2E environment starts the services with a raised `RATE_LIMIT_HTTP_PER_MINUTE` (the full suite legitimately makes more than 600 requests per minute against one tenant), while production keeps the default. The two domain-label E2E failures are re-investigated against this fix; no assertion is weakened.

## What is left to the builder

- Exact route compositions and component reuse.
- Rate-limit numbers and retention window.
- Sequence/reference generation details.
- The assembly meeting types and motion statuses in the contracts.
