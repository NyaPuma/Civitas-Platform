# Citizen Identity and Real Voting Enablement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable real citizen voting when an operator configures a generic OIDC provider (Chave Móvel Digital as the documented example): server-side authorization-code login, per-cycle NIF eligibility registry, and a 90-day ballot-receipt retention job — while unconfigured deployments stay fail-closed exactly as today.

**Architecture:** The participation service gains a login flow (`GET /public/voter/login` → IdP redirect with state+PKCE → `GET /voter/callback` exchanging the code server-side, verifying the id_token with the existing OIDC provider, checking the eligibility registry, issuing the existing single-use nonce) and a staff eligibility-import API over a new hashed registry table. The worker gains a retention sweep. The web voting section gains the sign-in-first journey (BFF redirect, fragment-carried nonce, denied/error states). The fixture provider remains dev-only and untouched.

**Tech Stack:** TypeScript, Fastify, PostgreSQL (RLS), Redis (nonce + login state), `jose` (JWKS verification), node:crypto (PKCE, HMAC), Next.js web BFF, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-citizen-identity-voting-design.md`

## Global Constraints

- Fail closed everywhere: no/partial provider config, unknown state, missing registry row, missing pepper → no ballot path. Partial OIDC env configuration is a startup error naming the missing keys.
- The browser never holds an id_token, authorization code (beyond the callback query), or any client secret. The voting nonce returns in the URL fragment only.
- Eligibility is per-cycle and NIF-primary: `PARTICIPATION_VOTER_ELIGIBILITY_CLAIM` is configurable, but the documented CMD example and the pinned integration path use `nif`. Raw identifiers are never stored or logged — only HMAC-SHA256 hashes under `PARTICIPATION_VOTER_HASH_PEPPER`.
- Duplicate prevention keys on the eligibility-key hash (one roll entry = at most one ballot), stored in the existing `subject_hash` columns (names unchanged).
- Existing ballot invariants unchanged: identity-separated ballots, nonce consumed atomically before the transaction, receipt hash only, no voter data in realtime/audit/logs.
- Tenant identity from verified host (login) or server-side state record (callback) only; `returnTo` origin must equal the resolved tenant host origin.
- Every write route uses `requirePrincipal(..., permission)`; eligibility import requires `participation:manage`. Navigation is never the gate.
- All new copy in the 53 catalogs (en-GB source, hand-written pt-PT, 51 machine drafts); parity green. English identifiers/comments; no restricted legacy identifiers.
- Keep every task's covering tests green and the production buildable at each commit.

## Review Focus

- A citizen authenticating with two different IdP subjects but the same NIF must not cast twice: expect the second ballot rejected (409) by the registry unique on the eligibility hash — pinned in Task 6 (flows through Task 3's nonce issuance).
- A tampered, replayed, or expired callback `state`, or a `returnTo` on a foreign origin, must end in the generic denial redirect — never an open redirect, never a nonce — pinned in Task 3.
- Staff importing raw NIFs must leave only HMACs in the database and logs, and importing against another tenant's cycle must 404 — pinned in Task 2.
- An operator setting only some voter OIDC env vars (or setting them without the pepper) must fail startup loudly — never fall back to open eligibility or the fixture — pinned in Task 1.
- The retention sweep at the 90-day boundary must delete only due receipts, leaving ballots, the voter registry, and other tenants' rows untouched — pinned in Task 4.

---

## File map

- Modify: `apps/participation/src/voter-identity.ts` (provider contract, claim extraction, factory validation), `apps/participation/src/config.ts` (new env), `apps/participation/src/voting.ts` (hashing, eligibility at nonce issuance, `identityMode`), `apps/participation/src/routes/voting.ts` (login/callback/assertion), `apps/participation/src/app.ts` (wiring), `packages/contracts/src/participation.ts` (schemas), `packages/contracts/src/events.ts` (one new event type), `apps/participation/test/helpers.ts` (voter config passthrough), `.env.example`, `compose.yaml` (worker env).
- Create: `apps/participation/migrations/007_voter_eligibility.sql`, `008_receipt_retention.sql`, `apps/participation/src/eligibility.ts`, `apps/participation/src/routes/eligibility.ts`, `apps/participation/src/voter-login.ts`, `apps/participation/test/stub-idp.ts`, `apps/worker/src/participation-retention.ts`, `apps/web/src/app/api/voter/login/route.ts`.
- Modify: `apps/worker/src/{config,app}.ts`, `apps/worker/test/helpers.ts`, `apps/web/src/app/participation/[cycle]/voting-section.tsx`, web catalogs, `docs/architecture/participation.md`, `docs/architecture/permissions-participation.md`, `docs/operations/testing.md`, `DESIGN.md`.
- Test: `apps/participation/test/unit/voter-identity.test.ts`, `apps/participation/test/integration/{eligibility,voter-login,voting}.test.ts`, `apps/worker/test/integration/participation-retention.test.ts`, web unit parity, `apps/web/e2e/participation.spec.ts`.

### Task 1: Provider contract, eligibility hashing, config validation

**Files:**
- Modify: `apps/participation/src/voter-identity.ts`, `apps/participation/src/config.ts`, `apps/participation/src/voting.ts` (hash call sites only), `apps/participation/test/helpers.ts`
- Test: `apps/participation/test/unit/voter-identity.test.ts`

**Interfaces:**
- Produces: `VoterIdentityProvider.verify(assertion: string, cycleId: string, expectedNonce?: string): Promise<{ subject: string; eligibilityKey: string }>` (OIDC implementation also rejects when a supplied expectedNonce differs from the token's `nonce` claim); `normalizeEligibilityKey(claim: string, value: string): string` (`nif` → digits only, `email` → trim+lowercase, otherwise trim); `hashEligibilityKey(claim: string, value: string, pepper: string): string` = hex HMAC-SHA256 of `` `${claim}:${normalizeEligibilityKey(claim, value)}` ``; `OidcVoterIdentityOptions.eligibilityClaim` (extraction: the named claim must be a non-empty string in the id_token, else `UnauthorizedError`); `VoterIdentityConfig` gains `oidc.authUrl/tokenUrl/clientId/clientSecret/redirectUri/scopes`, `eligibilityClaim`, `hashPepper`.
- Config: `PARTICIPATION_VOTER_{AUTH_URL,TOKEN_URL,CLIENT_ID,CLIENT_SECRET,REDIRECT_URI,SCOPES,ELIGIBILITY_CLAIM,HASH_PEPPER}` in `ParticipationConfig`. Factory rule: fixture flag in production still throws; if **any** OIDC env (issuer/audience/JWKS/auth/token/clientId/secret/redirect/pepper) is set but any is missing → throw `Error` naming the missing env keys; none set → `null` (today's disabled behaviour). Defaults: claim `sub`, scopes `openid`.

- [ ] **Step 1: Failing unit tests** — OIDC verify returns `{subject, eligibilityKey}` extracting the configured claim (`nif`: `"123 456 789"` → key `"123456789"`); missing/empty claim → `UnauthorizedError`; mismatched `nonce` claim vs `expectedNonce` → `UnauthorizedError`; `normalizeEligibilityKey` table cases; `hashEligibilityKey` differs from raw value and from unsalted SHA-256, stable for same input+pepper; factory: partial OIDC env (issuer only) throws naming missing keys; OIDC without pepper throws; no env → `null`; fixture verify returns `{subject, eligibilityKey: subject}` (the `ineligible`-prefix rejection semantics move into `issueVoterNonce`'s fixture branch in Task 3; Task 1 keeps today's behaviour by computing eligibility there as: fixture → prefix rule, OIDC → current `true`, replaced by the registry in Task 3).
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement** in `voter-identity.ts` + `config.ts`; update `subjectHash` call sites in `voting.ts` and test helpers (`voterIssuer` etc. fields become the full config object) without changing behaviour yet (fixture path must stay green).
- [ ] **Step 4: Run** participation unit + existing voting integration suites; typecheck; lint.
- [ ] **Step 5: Commit.**

### Task 2: Eligibility registry (migration, import API, audit event)

**Files:**
- Create: `apps/participation/migrations/007_voter_eligibility.sql`, `apps/participation/src/eligibility.ts`, `apps/participation/src/routes/eligibility.ts`
- Modify: `packages/contracts/src/participation.ts`, `packages/contracts/src/events.ts`, `apps/participation/src/app.ts`, `apps/participation/test/helpers.ts` (reset list already truncates by table name — add `voter_eligibility`)
- Test: `apps/participation/test/integration/eligibility.test.ts`

**Interfaces:**
- Produces: table `voter_eligibility(id, tenant_id, cycle_id, key_hash, batch_id, created_at)` with `UNIQUE(tenant_id, cycle_id, key_hash)`, composite FK `(cycle_id, tenant_id)` → `budget_cycles(id, tenant_id)`, RLS ENABLE+FORCE + standard tenant policy; `importEligibility(pool, context, cycleId, identifiers: string[], correlationId): Promise<{batchId, inserted, duplicates}>`; `countEligibility(pool, context, cycleId): Promise<{total, batches: {batchId, count, createdAt}[]}>`; `isEligible(client, tenantId, cycleId, keyHash): Promise<boolean>`; contracts `importEligibilityRequestSchema {identifiers: string[1..5000] each 1..200}`, `importEligibilityResponseSchema`, `eligibilitySummarySchema`; route `POST /participation/cycles/:id/eligibility/imports` (`participation:manage`), `GET /participation/cycles/:id/eligibility` (`participation:read`); event type `participation.eligibility.imported` emitted transactionally (tenant/cycle/batch/counts only) via the Task-8 envelope helper.
- Hashing uses Task 1's `hashEligibilityKey` with the configured claim+pepper from app config (threaded through app options like other config).

- [ ] **Step 1: Failing integration tests** — import stores only hashes (raw NIF absent from every column and from the response); normalization dedupes `"123 456 789"` vs `"123456789"` (1 inserted, 1 duplicate); second import of same roll → all duplicates; viewer/operator without `manage` → 403; foreign cycle → 404; summary returns counts only (no hash/key fields); exactly one outbox row `participation.eligibility.imported` with no identifiers in payload; cycle in any non-draft state importable, unknown cycle 404.
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement** migration + service + routes + contract schemas + event registration in app.
- [ ] **Step 4: Run** eligibility + full participation suites; contracts tests; typecheck; lint.
- [ ] **Step 5: Commit.**

### Task 3: Server-side login flow, callback, stub IdP, identityMode

**Files:**
- Create: `apps/participation/src/voter-login.ts`, `apps/participation/test/stub-idp.ts`
- Modify: `apps/participation/src/routes/voting.ts`, `apps/participation/src/voting.ts`, `packages/contracts/src/participation.ts` (`votingStateSchema.identityMode`), `apps/participation/src/app.ts`, `apps/participation/test/helpers.ts`
- Test: `apps/participation/test/integration/voter-login.test.ts`, `apps/participation/test/unit/voter-login.test.ts`

**Interfaces:**
- Produces: `createVoterLoginStateStore(redis)` with `create({tenantId, cycleId, returnOrigin}): Promise<{state, codeVerifier, nonce}>` (Redis key `participation:voter-login:{state}`, TTL 300s, value JSON incl. verifier) and `consume(state): Promise<record|null>` (atomic GETDEL); `buildAuthorizeUrl(config, login): string` (`response_type=code&client_id&redirect_uri&scope&state&nonce&code_challenge_method=S256&code_challenge`); `exchangeAuthorizationCode(config, {code, codeVerifier}, fetchFn?): Promise<string /* id_token */>` (form POST to token endpoint, Basic client auth); routes `GET /public/voter/login?cycleId&returnTo` (host-resolved; validates cycle exists for tenant and `returnTo` origin == tenant host origin; 302 to authorize URL; generic 404/409 otherwise) and `GET /voter/callback?code&state` (consume state → exchange → `provider.verify(idToken, cycleId, state.nonce)` → eligibility via Task 2 `isEligible` → issue existing nonce → 302 `returnTo#voterNonce=…`; denied → `#voting=denied`; any failure → `#voting=error`; never echoes internals).
- `issueVoterNonce` refactor: accepts verified `{subject, eligibilityKey}`; OIDC mode decides eligibility from the registry (fixture mode keeps prefix semantics); nonce payload `subjectHash` = Task 1 HMAC of the eligibility key. `POST /voter/assertion` funnels through the same helper.
- `getVotingState` returns `identityMode: "oidc"|"fixture"|"none"` (contracts schema updated accordingly); `votingEnabled` unchanged.
- Rate limits on login/callback/assertion per IP (+tenant where the pattern exists): follow the anonymous-proposal limiter pattern in `routes/public.ts`; exact numbers as named constants in `voting.ts`, tested at boundary (over-limit → 429).
- Stub IdP (`test/stub-idp.ts`): exports a started local HTTP server with JWKS (jose-generated key), `/.well-known` not required, token endpoint issuing signed id_tokens for a chosen subject+claims, and a helper `authorizeUrl` mirroring the real redirect so tests drive login→callback→nonce→ballot end-to-end.

- [ ] **Step 1: Failing unit tests** — authorize URL contains state/nonce/PKCE S256 and configured endpoints; state store single-use (second consume → null) and TTL shape; exchange posts correct form + Basic auth against stub fetch (assert request, return id_token).
- [ ] **Step 2: Failing integration tests** — full stub-IdP flow: login 302 → callback 302 with `#voterNonce` → ballot cast succeeds, exactly one ballot/registry row, registry value is the eligibility HMAC; NIF not in registry → `#voting=denied`, no nonce issued (ballot attempt without nonce fails); tampered/expired/replayed state → `#voting=error`; foreign `returnTo` origin → refused at login; cycle not in voting → generic refusal; missing claim in token → denied; rate-limit boundary → 429.
- [ ] **Step 3: Implement** login module, routes, nonce refactor, `identityMode`, stub IdP.
- [ ] **Step 4: Run** voter-login + voting + all participation suites; typecheck; lint.
- [ ] **Step 5: Commit.**

### Task 4: Receipt retention job (worker)

**Files:**
- Create: `apps/participation/migrations/008_receipt_retention.sql`, `apps/worker/src/participation-retention.ts`
- Modify: `apps/worker/src/{config,app}.ts`, `apps/worker/test/helpers.ts`, `.env.example`, `compose.yaml` (worker `PARTICIPATION_DATABASE_URL`)
- Test: `apps/worker/test/integration/participation-retention.test.ts`

**Interfaces:**
- Produces: SQL function `participation_retention_tenant_ids(retention_days integer) RETURNS SETOF uuid` (`SECURITY DEFINER`, returns distinct tenant ids having receipts older than the window; `GRANT EXECUTE … TO civitas_app`); worker `runParticipationRetentionSweep({pool, retentionDays, logger}): Promise<{tenants, deleted}>` deleting per tenant inside `withTenantTransaction` (`DELETE FROM ballot_receipts WHERE created_at < now() - retention_days * interval '1 day'`); `startParticipationRetentionLoop({pool, retentionDays, intervalMs, logger}): {stop()}`; config `PARTICIPATION_RECEIPTS_RETENTION_DAYS` (default 90), `PARTICIPATION_RETENTION_INTERVAL_MS` (default 86400000); app wiring mirrors the territorial scheduler lifecycle (start + onClose stop/end).
- Worker integration tests reuse the participation test databases via `TEST_PARTICIPATION_DATABASE_URL` / `TEST_PARTICIPATION_MIGRATION_URL` (extend `apps/worker/test/helpers.ts` env reads; `skipIf` pattern preserved).

- [ ] **Step 1: Failing integration test** — seed receipts at 91d/90d/89d across two tenants: sweep deletes only the 91d row, ballots and `voter_registry` intact, second tenant untouched beyond its own due rows; sweep is idempotent (second run deletes 0).
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement** migration + worker loop + config/compose/env wiring.
- [ ] **Step 4: Run** worker suite (unit + integration), participation suite unaffected, typecheck, lint; `docker compose config` sanity if compose changed.
- [ ] **Step 5: Commit.**

### Task 5: Web sign-in journey (BFF redirect, voting section, catalogs)

**Files:**
- Create: `apps/web/src/app/api/voter/login/route.ts`
- Modify: `apps/web/src/app/participation/[cycle]/voting-section.tsx`, `apps/web/src/lib/participation.ts` (identityMode passthrough if typed there), all 53 `apps/web/messages/*.json`
- Test: web unit parity (`apps/web` test suite), existing participation E2E (fixture regression)

**Interfaces:**
- Produces: BFF `GET /api/voter/login?cycleId=<uuid>` → 302 to `{PARTICIPATION_URL}/public/voter/login?cycleId=…&returnTo=<tenant host origin>/participation/<cycleId>` (host preserved so the service resolves the same tenant; invalid cycleId → 400). The participation service remains the authority on `returnTo` validation.
- Voting section: `identityMode=oidc` + voting open → sign-in button (new catalog keys under `participation.voting.*`); form disabled until nonce; on mount parse location fragment (`voterNonce` → enable + `history.replaceState` clear; `voting=denied` → not-eligible copy; `voting=error` → generic copy); expired-nonce ballot 409 → show re-authentication prompt. Fixture mode rendering unchanged.

- [ ] **Step 1: Failing tests** — web unit: fragment parsing decides state (nonce/denied/error/none); BFF route validation (missing/invalid cycleId → 400; valid → redirect target shape with Host preserved). Catalog parity test must fail until all 53 updated.
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement** BFF route + voting-section states + en-GB/pt-PT keys + 51 machine translations (identical placeholders).
- [ ] **Step 4: Run** web unit suite + parity, participation E2E (fixture journey regression), typecheck, lint, web production build.
- [ ] **Step 5: Commit.**

### Task 6: Duplicate/edge hardening at the ballot boundary

**Files:**
- Test: `apps/participation/test/integration/voter-login.test.ts` (extend), `apps/participation/test/integration/voting.test.ts` (regression)
- Modify: only if a test exposes a real defect (`apps/participation/src/voting.ts` / `voter-login.ts`)

**Interfaces:**
- Pins the Review Focus case end-to-end with the stub IdP: same NIF, two different subjects → first ballot casts, second login still issues a nonce (registry decides eligibility, not prior voting), second cast → 409 and still exactly one ballot + one registry row. Also: eligibility import after first ballot does not reset prevention; claim change between logins (same person, `nif` vs `sub` claim configs are per-deployment, so this pins same-config behaviour only).

- [ ] **Step 1: Write the failing (characterization) tests** for the two-subject/same-NIF case and the post-ballot import case.
- [ ] **Step 2: Run to verify** — expected pass if Tasks 1–3 are correct; any failure is a real defect to fix minimally in `voting.ts`.
- [ ] **Step 3: Fix only if exposed; rerun** voting + voter-login + eligibility suites.
- [ ] **Step 4: Commit** (tests, plus fix if any).

### Task 7: Documentation and final gates

**Files:**
- Modify: `docs/architecture/participation.md`, `docs/architecture/permissions-participation.md`, `docs/operations/testing.md`, `DESIGN.md`, `.env.example` (CMD example block)
- Test: full gates (no new test files unless a gate exposes a defect)

**Interfaces:**
- Docs state: login flow sequence, eligibility registry + import API + HMAC/pepper operational rules (static pepper, rotation = re-import between cycles, never mid-cycle), retention job, full env table, CMD example configuration with "take endpoints/scopes from IdP metadata and verify" caveat, limitations (claim must be in id_token v1; API-only roll loading; voting disabled when unconfigured; no legal-validity claim).

- [ ] **Step 1: Update docs** (commit separately from any fixes).
- [ ] **Step 2: Run every gate**: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `NODE_ENV=production npm run build`, focused Playwright (`participation.spec.ts`, `participation-staff.spec.ts`, `assemblies.spec.ts`) and the full web E2E if the environment allows, terminology checker (`node Scripts/check-project-terms.mjs` from workspace root), fresh-database migration run for participation (007/008 included), existing-volume `npm run db:migrate` idempotence.
- [ ] **Step 3: Fix regressions** at the root cause; inspect the final diff vs `main` for unrelated files, secrets, or generated artifacts.
- [ ] **Step 4: Commit and report** (architecture, features, migrations/API, security guarantees, test actuals, limitations, PR). Do not merge.

---
