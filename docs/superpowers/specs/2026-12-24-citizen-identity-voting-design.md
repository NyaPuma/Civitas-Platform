# Citizen identity and real voting enablement

## Intent

The participation phase shipped secure voting infrastructure with public
ballot submission disabled, because no verified citizen identity provider
existed. This phase connects a real one: server-side OIDC authorization-code
flow (generic issuer configuration — autenticacao.gov.pt / Chave Móvel
Digital is the expected first deployment, not a hardcoded integration),
per-cycle eligibility registry, retention job for ballot receipts, and the
citizen sign-in journey in the web UI. When an operator configures a real
provider, voting becomes reachable end-to-end; without configuration it
stays exactly as fail-closed as today (503 / `votingEnabled: false`).

## Goals

- A citizen on a cycle page clicks "sign in to vote", authenticates at the
  configured IdP, returns, proves eligibility for that cycle, casts the
  existing approval ballot with the existing nonce/ballot invariants, and
  receives the existing receipt.
- The browser never holds the citizen's id_token or any client secret; all
  token handling happens server-side in the participation service.
- Eligibility is decidable by the municipality: a per-cycle registry of
  eligible citizen identifiers, loaded by staff (`participation:manage`),
  stored only as keyed hashes.
- Ballot receipts older than the retention window (90 days) are deleted by
  a worker job; ballots and the voter registry are retained (prior
  decision, unchanged).

## Non-goals

- Citizen accounts, profiles, or sessions in the platform. Authentication
  exists only to obtain a single-use voting nonce.
- Authenticated proposal submission. Proposals stay anonymous + moderated.
- Self-service voter registration or eligibility appeals workflow.
- Multiple simultaneous IdPs. One configured issuer per deployment.
- Any claim that the product certifies legal validity of an election. When
  an operator enables a real provider, legal responsibility for the vote
  remains with the operator and their jurisdiction; the docs must say so.

## Anti-goals

- No citizen identifier (subject, NIF, email) in logs, audit events,
  realtime payloads, URLs that reach servers, or analytics.
- No eligibility decision in the browser; the server-derived state and the
  nonce store stay authoritative.
- No silent degradation: partial OIDC configuration is a startup error,
  not a quietly disabled voter flow.

## Current state (from the participation phase)

- `VoterIdentityProvider.verify(assertion, cycleId)` exists. The OIDC
  implementation verifies a JWT against configured issuer/audience/JWKS
  and returns `eligible: true` unconditionally. The fixture provider is
  dev-only and refused in production.
- `POST /voter/assertion` verifies an assertion, stores a single-use
  Redis nonce (5 min), `POST /cycles/:id/ballots` consumes it atomically,
  duplicate prevention via `voter_registry` unique `(cycle_id,
  subject_hash)`, receipts store only a hash.
- `GET /cycles/:id/voting` returns server-derived `votingEnabled` and the
  ballot limit. The web voting section can only exercise the fixture path.

## Approaches considered

- **A — Server-side authorization-code flow (chosen).** Browser →
  participation login endpoint → 302 to the IdP authorize URL (state +
  PKCE S256) → IdP redirects to the service callback → service exchanges
  the code at the token endpoint (client secret server-side), verifies
  the id_token with the existing OIDC verification, checks the
  eligibility registry, issues the existing nonce, redirects back to the
  cycle page. Generic over issuers; Chave Móvel Digital is configuration.
- **B — Assertion posting (rejected).** Keep only `POST /voter/assertion`
  and let the citizen obtain a token somehow client-side. No standard
  citizen web journey; puts tokens in browser JavaScript; fragile.
- **C — CMD-specific integration (rejected as a separate build).** Bake
  autenticacao.gov.pt endpoints/flow into the product. Couples every
  tenant to one national IdP. Covered by documenting CMD as the example
  configuration of A, with endpoints taken from IdP metadata at deploy
  time (never pinned in code).

## Decisions (owner-confirmed in this conversation)

- Approach A (server-side flow, generic OIDC configuration).
- Eligibility = per-cycle staff-loaded registry (option 1 of 3). The
  provider proves identity only; the service decides eligibility.
  Alternatives rejected: any-verified-citizen (municipality cannot
  restrict the roll) and IdP-attribute rules (depends on claims each IdP
  exposes under consent).
- Roll identifier (owner-confirmed): **NIF** is the primary documented
  and tested path (the CMD example configuration sets
  `PARTICIPATION_VOTER_ELIGIBILITY_CLAIM=nif` with the IdP's attribute
  scopes). The claim remains configurable (`sub`/e-mail supported), but
  acceptance tests pin the NIF normalization/hashing path.
- Roll loading (owner-confirmed): **API-only this phase.** Staff import
  via the authenticated API (integrator script). A staff upload UI with
  per-row reporting is a follow-up, deliberately out of scope here.

## Design

### Provider contract

`VoterIdentityProvider.verify(assertion, cycleId)` now returns
`{ subject, eligibilityKey }` (identity only). Eligibility is computed by
the service:

- OIDC mode: `eligibilityKey` is the configured claim
  (`PARTICIPATION_VOTER_ELIGIBILITY_CLAIM`, default `sub`). The service
  hashes it (HMAC-SHA256 with `PARTICIPATION_VOTER_HASH_PEPPER`,
  normalized per claim: `sub` trimmed exact, e-mail lower-cased, `nif`
  digits only) and checks `voter_eligibility` for `(cycle_id, key_hash)`.
  No row → not eligible. Fail closed on empty registry.
- Duplicate prevention keys on the **eligibility-key hash**, not the IdP
  subject: one roll entry may cast at most one ballot even if the citizen
  somehow authenticates with two subjects, and the nonce store binds the
  same hash. The existing `subject_hash` columns store this HMAC value
  (column names unchanged; raw subjects are never stored). Distinct
  citizens must never share an eligibility identifier — that is the
  roll's contract, enforced at import time by normalization.
- Fixture mode (dev only): unchanged behaviour (`ineligible` prefix),
  registry skipped. The fixture path can never exist in production.

`subject_hash` in the voter registry and nonce store becomes the HMAC of
`subject` under the same pepper (OIDC mode), replacing any unsalted hash.

### Login flow endpoints (participation service)

- `GET /public/voter/login?cycleId=…` — host-resolved tenant (same
  fail-closed rules as other public routes). Cycle must exist for the
  tenant and be in `voting`; otherwise the same generic denial the UI
  already shows. Creates a login state record in Redis (keyed by random
  state, TTL 5 min): `{ tenantId, cycleId, codeVerifier, nonce,
  returnOrigin }`. `returnTo` is accepted only if its origin equals the
  resolved tenant host origin (open-redirect protection); stored, not
  trusted from the callback. Responds 302 to the authorize URL:
  `response_type=code`, `client_id`, `redirect_uri` (configured single
  platform callback), `scope=openid`, `state`, `nonce`, PKCE S256
  `code_challenge`.
- `GET /voter/callback?code&state` — consumes the state atomically
  (single use; unknown/expired → generic error redirect). Exchanges the
  code at the configured token endpoint (form POST, client secret,
  `code_verifier`). Verifies the id_token via the existing OIDC
  verification (issuer/audience/JWKS, `nonce` claim must match the state
  nonce when present). Eligibility check → issue the existing voting
  nonce → 302 to `returnTo` with `#voterNonce=…` (fragment: never sent
  to a server, invisible in access logs). Ineligible →
  `#voting=denied`. Any failure → `#voting=error`. No error page ever
  echoes IdP responses, codes, or tokens. Nothing citizen-identifying is
  logged.
- `POST /voter/assertion` stays for the fixture path and direct
  non-browser clients; both paths funnel into one shared
  issue-nonce-after-eligibility-check helper.
- `GET /cycles/:id/voting` additionally returns `identityMode`:
  `"oidc" | "fixture" | "none"` so the UI renders the right affordance.
  `votingEnabled` semantics unchanged.

### Eligibility registry

- Table `voter_eligibility (id, tenant_id, cycle_id, key_hash, batch_id,
  created_at)`, `UNIQUE (tenant_id, cycle_id, key_hash)`, composite FK to
  the cycle, RLS FORCE + tenant policy like every other tenant table.
- `POST /participation/cycles/:id/eligibility/imports`
  (`participation:manage`): `{ identifiers: string[] }` (bounded request,
  builder sets the cap, e.g. 5,000; each normalized + HMAC-hashed
  server-side; raw identifiers never stored or logged). Inserts with
  `ON CONFLICT DO NOTHING`; returns `{ inserted, duplicates }`.
- `GET /participation/cycles/:id/eligibility` (`participation:read`):
  counts per cycle/batch only — never the identifiers or hashes.
- Emits `participation.eligibility.imported` outbox/audit event carrying
  tenant/cycle/batch/counts only.
- Import is allowed while the cycle exists (draft through voting);
  cross-tenant cycle ids 404 like every other staff route.

### Retention job (worker)

- Worker loop (interval configurable, default daily) deletes
  `ballot_receipts` rows older than
  `PARTICIPATION_RECEIPTS_RETENTION_DAYS` (default 90), per tenant inside
  tenant transactions. Ballots and `voter_registry` are untouched.
- Tenant enumeration must not bypass RLS from application code: a
  narrow `SECURITY DEFINER` function returning only tenant ids with due
  receipts, granted to the worker's participation pool role, is the
  expected mechanism (builder confirms against existing patterns).

### Rate limits

- Per-IP + per-tenant limits on login initiation, callback, and the
  assertion endpoint, reusing the service's existing limiter patterns
  (the anonymous-proposal limits are the model). Exact numbers are
  builder-set constants, tested at the boundary.

### Configuration

New env (all required together; **any** voter OIDC env present but
incomplete → startup error naming the missing keys; none present →
provider null, voting disabled as today):

- `PARTICIPATION_VOTER_ISSUER`, `PARTICIPATION_VOTER_JWKS_URL`,
  `PARTICIPATION_VOTER_AUDIENCE` (existing)
- `PARTICIPATION_VOTER_AUTH_URL`, `PARTICIPATION_VOTER_TOKEN_URL`,
  `PARTICIPATION_VOTER_CLIENT_ID`, `PARTICIPATION_VOTER_CLIENT_SECRET`,
  `PARTICIPATION_VOTER_REDIRECT_URI`
- `PARTICIPATION_VOTER_ELIGIBILITY_CLAIM` (default `sub`)
- `PARTICIPATION_VOTER_SCOPES` (default `openid`; the eligibility claim
  must arrive in the id_token for v1 — no userinfo call this phase)
- `PARTICIPATION_VOTER_HASH_PEPPER` (required in OIDC mode)

The pepper is a static per-deployment secret. Rotating it invalidates
every imported eligibility hash and all duplicate-prevention rows, and
raw identifiers cannot be re-derived — rotation therefore means
re-importing the roll and is only safe between cycles, pre-launch.
Assumption at design time: no environment holds real ballots yet (dev
and CI only, fixture mode), so adopting the pepper at first real
configuration is safe; switching fixture→OIDC mid-cycle in a live
environment is forbidden operationally and must be documented as such.

`.env.example` and `docs/architecture/participation.md` gain a CMD
example configuration with an explicit "take endpoints from the IdP's
published metadata; verify before production" caveat. No endpoint is
hardcoded in code.

### Web UI

- Voting section: when `identityMode=oidc` and voting is open, the
  primary action links through a web BFF redirect
  (`GET /api/voter/login?cycleId=…` on the tenant host) to the
  participation login endpoint, preserving the tenant host; the service
  return origin is the tenant host either way.
- Journey is **sign-in first, select after**: the ballot form stays
  disabled until a nonce is present. Selections are intentionally not
  preserved across the IdP redirect. The 5-minute nonce TTL runs from
  the callback; an expired nonce at ballot time returns the existing
  conflict/unauthorized path and the UI prompts re-authentication.
- On return: `#voterNonce` enables the existing approval ballot form and
  is cleared from the URL via `history.replaceState`;
  `#voting=denied` shows the not-eligible message; `#voting=error` shows
  a generic failure message. All new copy in the 53 catalogs (en-GB
  source, pt-PT hand-written, 51 machine drafts).
- Fixture dev affordance unchanged when `identityMode=fixture`.

### Testing

- Unit: authorize-URL construction (state/PKCE/nonce), state single-use
  consumption, token-exchange request shape (stubbed fetch), claim
  extraction + normalization + HMAC, eligibility decision, partial-config
  startup error, retention predicate.
- Integration: a stub IdP in the test harness (local JWKS + token
  endpoint + authorize redirect) drives the full
  login → callback → nonce → ballot path (NIF claim as the primary
  configuration); ineligible citizen denied;
  tampered/expired state denied; import stores hashes only (raw values
  absent from DB); cross-tenant import 404; retention deletes only due
  receipts; ballots/registry survive retention.
- E2E: fixture-mode citizen journey unchanged and green; OIDC-mode UI
  states covered against the stub IdP if the harness allows it within
  Playwright (builder decides; integration coverage is mandatory,
  E2E-against-stub is the stretch).
- Gates per phase rules: typecheck, lint, full tests, production build,
  Playwright, terminology checker, fresh-DB migrations.

## Constraints

- Fail closed everywhere: no/partial provider config, unknown state,
  missing registry row, pepper absent → no ballot path.
- Existing ballot invariants unchanged (identity-separated ballots,
  single-use nonce consumed before the transaction, receipt hash only).
- Tenant identity from host or login state only; callback tenant comes
  from the server-side state record, never from query parameters.
- No new realtime events for the voter flow (private citizen actions are
  not broadcast, even as hints).
- Canonical API/DB enum values unchanged; presentation copy via the 53
  catalogs only.

## What is left to the builder

- Exact route compositions and the BFF redirect mechanics.
- Retention tenant-enumeration mechanism (expected: narrow SECURITY
  DEFINER function; alternatives must keep RLS intact).
- Stub-IdP test harness shape, rate-limit numbers, import request cap,
  batch purge endpoint (include only if trivially safe).
- Whether `POST /voter/assertion` in OIDC mode stays public or becomes
  service-only, given the login flow covers browsers.
