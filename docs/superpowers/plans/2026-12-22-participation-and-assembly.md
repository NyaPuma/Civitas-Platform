# Participation and Assembly Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. Keep briefs and reports outside the repository (`/tmp/opencode/participation/`), never in a committed artifact.

**Goal:** Add a `apps/participation` bounded context for participatory budgeting and municipal assembly records, with secure (currently disabled) voting infrastructure, granular permissions, Civic Record public/management interfaces, realtime hints, audit events and 53-catalog parity - and fix the CI E2E regression found on `main`.

**Architecture:** New Fastify service on port 4008 with its own PostgreSQL database (`civitas_participation`), RLS, transactional outbox and relay; worker relay + realtime `participation` topic; web pages in `apps/web` via BFF proxies. Ballots are identity-separated and gated by a `VoterIdentityProvider` that fails closed until a verified citizen identity exists.

**Tech Stack:** TypeScript, Fastify, PostgreSQL/PostGIS, Redis, NATS JetStream, Next.js 16, next-intl, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-participation-and-assembly-design.md`

## Global Constraints

- Tenant identity only from the authenticated principal or the verified host; unknown/suspended hosts rejected. Never a browser-supplied tenant id.
- Every participation write route authorizes with `requirePrincipal(..., permission)`; navigation is never the gate.
- No anonymous voting. Public ballot submission stays disabled unless a real `VoterIdentityProvider` is configured; the fixture provider is refused when `NODE_ENV === "production"`.
- Ballots have no identity link; duplicate prevention is a unique `(cycle_id, subject_hash)`; nonce single use.
- Severity/operational semantics untouched; tenant branding tokens remain the only tenant styling.
- All new copy in the 53 catalogs (en-GB source, hand-written pt-PT, 51 machine drafts). Domain vocabularies in `domain-labels.ts`.
- Existing modules untouched except navigation, worker/realtime registration and the CI quota fix.
- English identifiers and comments; no restricted legacy identifiers.
- Keep the app production-buildable at the end of every task; every task ends with its covering tests.

## Review Focus

- A published/unpublished boundary leak: drafts, internal notes, assessor identity, rejected proposals, ballots or voter hashes must never reach a public page or realtime hint.
- Cross-tenant access through any route (proposal id, cycle id, meeting id) must 404/403, never return another tenant's row.
- The voting path must be impossible to reach with the fixture provider in production, with a spoofed tenant, without a nonce, twice with the same identity, or concurrently.
- Allocation must never exceed the budget and must be deterministic for ties; the frontend must never compute it.
- A state transition with invalid dates/budget must be rejected server-side even if the UI allowed it.
- The CI quota fix must make the existing E2E suite pass without weakening an assertion.

---

### Task 1: CI E2E regression fix

**Files:**
- Modify: `.github/workflows/ci.yml` (e2e job env), possibly `apps/web/playwright.config.ts`
- Test: CI run (re-run the failing specs locally with the same setting)

**Interfaces:** none (environment configuration).

- [ ] **Step 1: Reproduce the cause**

The latest main run (51132583209) failed 3 tests: the branding bypass test received `"Too many requests"` from identity instead of a contrast error, and two domain-label tests found no content. Hypothesis: the HTTP tenant quota (`RATE_LIMIT_HTTP_PER_MINUTE`, default 600) is exhausted by the full suite against one tenant.

Verify locally: run the full E2E suite, capture the identity logs for `429`/`Too many requests`, and confirm the failing requests are quota rejections (not timeouts).

- [ ] **Step 2: Raise the quota for the E2E environment only**

In the e2e job, export `RATE_LIMIT_HTTP_PER_MINUTE: 20000` (and the same for the web/realtime env if they read it) before starting the services. Production keeps 600. Add a comment that this is a test-environment setting, not a product change. If the web Playwright config needs it for `webServer`-managed runs, set it there too.

- [ ] **Step 3: Confirm the previously failing specs**

Run: `npm run e2e -w @civitas/web -- branding.spec.ts domain-labels.spec.ts`
Expected: PASS with no "Too many requests".

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/ci.yml apps/web/playwright.config.ts
git commit -m "Raise the HTTP quota for the E2E environment"
```

---

### Task 2: Participation service skeleton

**Files:**
- Create: `apps/participation/{package.json,tsup.config.ts,tsconfig.json,vitest.config.ts}`, `apps/participation/src/{app,config,index,migrate}.ts`, `apps/participation/test/{setup.ts,helpers.ts}`, `apps/participation/migrations/001_init.sql`
- Modify: `infra/postgres/init/01-roles-and-databases.sql`, `.env.example`, `package.json` (workspaces are automatic; add `db:migrate`/`dev` entries), `compose.yaml` (service + env), `apps/worker` env later in Task 10
- Test: `apps/participation/test/integration/health.test.ts`

**Interfaces:**
- Produces: `buildParticipationApp(options): Promise<ParticipationApp>` (`{ app, pool, verifyToken }`), config fields `port`, `databaseUrl`, `redisUrl`, `publicKeyBase64`, `trustProxy`, `rateLimitPerMinute`, `votingProvider` config.
- Database `civitas_participation` (+ `_test`) owned by `civitas_migrator`, app and relay grants.

- [ ] **Step 1: Write the failing test**

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParticipationTestApp, integrationEnabled, migrateParticipationTestDatabase, type ParticipationTestApp } from "../helpers.ts";

describe.skipIf(!integrationEnabled)("participation service", () => {
  let test: ParticipationTestApp;
  beforeAll(async () => { await migrateParticipationTestDatabase(); test = await createParticipationTestApp(); });
  afterAll(async () => { await test?.built.app.close(); });
  it("answers health", async () => {
    const response = await test.built.app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json().service).toBe("participation");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test -w @civitas/participation`
Expected: FAIL - workspace/module missing.

- [ ] **Step 3: Implement the skeleton**

Copy `apps/content` for app/config/index/migrate shape. Port 4008. `PARTICIPATION_DATABASE_URL`, `PARTICIPATION_MIGRATION_URL`, `TEST_PARTICIPATION_DATABASE_URL`, `TEST_PARTICIPATION_MIGRATION_URL`, `PARTICIPATION_RELAY_DATABASE_URL`. `001_init.sql` creates the `outbox` table exactly like operations (RLS, relay policies, grants) - domain tables come in later tasks. Add the databases and grants to the init script (document the existing-volume snippet in `docs/operations/testing.md`).

- [ ] **Step 4: Run the test**

Run: `npm run migrate -w @civitas/participation && npm test -w @civitas/participation`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/participation infra/postgres/init/01-roles-and-databases.sql .env.example package.json compose.yaml
git commit -m "Add the participation service skeleton and database"
```

---

### Task 3: Participation permissions and cycle lifecycle

**Files:**
- Modify: `packages/contracts/src/roles.ts`, `packages/contracts/src/index.ts`
- Create: `packages/contracts/src/participation.ts`, `apps/participation/src/participation.ts`, `apps/participation/src/routes/participation.ts`, `apps/participation/migrations/002_cycles.sql`
- Test: `packages/contracts/test/participation.test.ts`, `apps/participation/test/integration/cycles.test.ts`

**Interfaces:**
- Produces: `PARTICIPATION_PERMISSIONS`, `BUDGET_CYCLE_STATUSES`, `budgetCycleSchema`, `createBudgetCycleRequestSchema`, `updateBudgetCycleRequestSchema`, `nextCycleStatus(current, action)` pure transition, `validateCycleWindow(input): string[]` (errors), and `/participation/cycles` CRUD + `POST /participation/cycles/:id/transition { action, expectedVersion }`.

- [ ] **Step 1: Write the failing contracts test**

```ts
it("only allows the documented cycle transitions", () => {
  expect(nextCycleStatus("draft", "publish")).toBe("submission");
  expect(nextCycleStatus("submission", "close_submission")).toBe("review");
  expect(nextCycleStatus("review", "open_voting")).toBe("voting");
  expect(nextCycleStatus("voting", "close_voting")).toBe("closed");
  expect(nextCycleStatus("closed", "publish_results")).toBe("published");
  expect(() => nextCycleStatus("draft", "open_voting")).toThrow();
});

it("rejects inconsistent windows and budgets", () => {
  const errors = validateCycleWindow({
    budgetCents: 100, minProposalCents: 200, maxProposalCents: 300,
    submissionOpensAt: "2026-01-10", submissionClosesAt: "2026-01-01",
    reviewClosesAt: "2026-01-15", votingOpensAt: "2026-01-12", votingClosesAt: "2026-01-20",
  });
  expect(errors.length).toBeGreaterThanOrEqual(3);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test -w @civitas/contracts -- test/participation.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement contracts and permissions**

`PERMISSIONS` gains `participation:read`, `participation:manage`, `participation:review`, `participation:publish`, `assembly:manage`. `permissionsForRole`: tenant_admin all five; operator read+review; viewer read. `participation.ts` has the cycle constants, schemas (`budgetCents` integer > 0, dates as ISO strings), `nextCycleStatus` and `validateCycleWindow` (min ≤ max ≤ budget, dates strictly ordered: submission opens < closes ≤ review closes < voting opens < voting closes).

- [ ] **Step 4: Write the failing integration test**

```ts
it("creates a cycle as a tenant admin and rejects a viewer", async () => {
  const created = await test.built.app.inject({ method: "POST", url: "/participation/cycles",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { name: "OP 2027", description: "Orçamento participativo", year: 2027,
      budgetCents: 10000000, minProposalCents: 100000, maxProposalCents: 500000,
      submissionOpensAt: "2027-01-01T00:00:00.000Z", submissionClosesAt: "2027-02-01T00:00:00.000Z",
      reviewClosesAt: "2027-02-15T00:00:00.000Z", votingOpensAt: "2027-03-01T00:00:00.000Z",
      votingClosesAt: "2027-03-31T00:00:00.000Z" } });
  expect(created.statusCode).toBe(201);
  expect(created.json().status).toBe("draft");
  const denied = await test.built.app.inject({ ...same, headers: auth(viewerToken) });
  expect(denied.statusCode).toBe(403);
});

it("rejects an invalid transition and a stale version", async () => { ... });
it("never returns another tenant's cycle", async () => { ... });
```

- [ ] **Step 5: Run to verify it fails, implement, run again**

Run: `npm test -w @civitas/participation -- test/integration/cycles.test.ts`
Expected: FAIL then PASS after implementing the migration (`budget_cycles` with RLS and CHECK constraints), service and routes (`requirePrincipal` with manage/publish per the matrix, optimistic `expectedVersion`, invalid transitions 409).

- [ ] **Step 6: Commit**

```bash
git add packages/contracts apps/participation
git commit -m "Add participation permissions and the budget cycle lifecycle"
```

---

### Task 4: Public participation portal

**Files:**
- Create: `apps/participation/src/routes/public.ts`, `apps/web/src/app/participation/page.tsx`, `apps/web/src/app/participation/[cycle]/page.tsx`, `apps/web/src/app/api/public/participation/...`
- Modify: `apps/web/src/lib/navigation.ts`, catalogs (all 53)
- Test: `apps/participation/test/integration/public-cycles.test.ts`, `apps/web/e2e/participation.spec.ts`

**Interfaces:**
- Produces: `GET /public/participation/cycles` (host-resolved; only non-draft cycles; sanitized summary) and `GET /public/participation/cycles/:id` (public fields only). Web pages render the list and one cycle with rail (authority, dates, budget, status).

- [ ] **Step 1: Failing integration tests** - unknown/suspended host 404; a draft cycle is absent; a published cycle returns only public fields (no internal notes, no created_by); cross-tenant empty.
- [ ] **Step 2: Run to verify failure, implement, rerun.**
- [ ] **Step 3: Failing E2E** - `participation.spec.ts`: a citizen opens `/participation`, sees the cycle, opens it, sees dates and budget, and never sees "draft".
- [ ] **Step 4: Implement the web pages** with the Civic Record shell; new copy in all 53 catalogs (en-GB first, pt-PT hand-written, 51 machine batches); navigation entries gated by `participation:read` for staff and public for anonymous.
- [ ] **Step 5: Run E2E + parity, commit.**

```bash
git commit -m "Publish participation cycles on the citizen portal"
```

---

### Task 5: Proposals - anonymous submission and public discovery

**Files:**
- Create: `apps/participation/src/proposals.ts`, migration `003_proposals.sql`, `apps/participation/src/routes/proposals.ts`, `apps/web/src/app/api/public/proposals/route.ts`, `apps/web/src/app/proposals/[id]/page.tsx`, `apps/web/src/components/proposal-form.tsx`
- Modify: catalogs, `domain-labels.ts` (`proposalCategory`, `proposalStatus`), map page links
- Test: `apps/participation/test/integration/proposals.test.ts`, `apps/web/e2e/participation.spec.ts`

**Interfaces:**
- Produces: `POST /public/proposals` (host-resolved, rate-limited, honeypot, creates `submitted` under `SYSTEM_ACTOR_ID`), `GET /public/proposals` (published only), `GET /public/proposals/:id` (published only), `proposalSchema`/`publicProposalSchema`/`createPublicProposalRequestSchema`.
- `proposals` columns per the design; reference `PB-<year>-<sequence>` from a sequence per tenant; unique `(tenant_id, reference)`.

- [ ] **Step 1: Failing tests** - valid anonymous submission creates a hidden proposal; burst → 429 with no rows; honeypot → 201 and no row; unknown host 404; unpublished proposal 404 publicly; cross-tenant 404; published proposal appears with sanitized fields.
- [ ] **Step 2: Run to verify failure, implement, rerun.**
- [ ] **Step 3: Failing E2E** - in pt-PT a citizen submits a proposal from `/participation/[cycle]`, sees the confirmation reference, and the proposal is not yet public.
- [ ] **Step 4: Implement UI + catalogs**, including a map link on the proposal page.
- [ ] **Step 5: Run E2E + parity, commit.**

---

### Task 6: Technical evaluation board

**Files:**
- Create: `apps/participation/src/assessments.ts`, migration `004_assessments.sql`, `apps/participation/src/routes/assessments.ts`, `apps/web/src/app/participation/review/page.tsx`, `apps/web/src/components/proposal-review-board.tsx`
- Modify: catalogs
- Test: `apps/participation/test/integration/assessments.test.ts`, `apps/web/e2e/participation-staff.spec.ts`

**Interfaces:**
- Produces: `GET /participation/proposals` (staff, all statuses), `POST /participation/proposals/:id/assessments` (append-only: feasibility, eligibility, estimatedCostCents, internalNotes, decision), `POST /participation/proposals/:id/status { status, expectedVersion, reason }`, `POST /participation/proposals/:id/documents { documentId }`, `POST /participation/proposals/:id/publish`.
- `proposal_revisions` append-only on any staff edit; the original is never overwritten.

- [ ] **Step 1: Failing tests** - operator can assess but not publish; viewer 403; assessor identity stored but excluded from public projection; status transitions validated; revision history preserved; published proposal becomes public; rejected stays private; stale version 409; cross-tenant 404.
- [ ] **Step 2: Run to verify failure, implement, rerun.**
- [ ] **Step 3: Review board UI** (rail with counts, record rows, assessment form, document link) + catalogs.
- [ ] **Step 4: E2E** - staff reviews and approves a submitted proposal, it becomes public with a "revised" marker only when revised.
- [ ] **Step 5: Commit.**

---

### Task 7: Voting infrastructure (public voting disabled)

**Files:**
- Create: `apps/participation/src/voter-identity.ts`, `apps/participation/src/voting.ts`, migration `005_voting.sql`, `apps/participation/src/routes/voting.ts`, `apps/web/src/app/participation/[cycle]/voting-section.tsx`
- Modify: `packages/contracts/src/participation.ts`, catalogs
- Test: `apps/participation/test/unit/voter-identity.test.ts`, `apps/participation/test/integration/voting.test.ts`

**Interfaces:**
- Produces: `VoterIdentityProvider { verify(assertion, cycleId): Promise<{ subject; eligible }> }`, `OidcVoterIdentityProvider`, `FixtureVoterIdentityProvider` (only when allowed), `POST /voter/assertion`, `POST /cycles/:id/ballots`, `GET /cycles/:id/voting`, `POST /participation/cycles/:id/results/recompute`.
- Tables: `voter_registry(cycle_id, subject_hash, UNIQUE(cycle_id, subject_hash))`, `ballots(id, cycle_id, choices jsonb, cast_at)`, `ballot_receipts(cycle_id, receipt_hash, created_at)`, `result_snapshots(cycle_id, payload jsonb, created_at)`.

- [ ] **Step 1: Failing unit tests** - `readableInk`-style pure rules: assertion verification maps a fixture assertion to a subject; an ineligible subject is rejected; the fixture provider is refused when `NODE_ENV === "production"` (assert the factory throws).
- [ ] **Step 2: Failing integration tests** - with the fixture provider: a nonce is single use (second ballot 409); two ballots for one subject → duplicate rejected; concurrent `Promise.all` casts produce exactly one ballot; the ballot row has no voter reference; tally is deterministic and equals a hand-computed expectation; with no provider configured, every ballot endpoint returns 503 and the cycle page exposes `votingEnabled: false`.
- [ ] **Step 3: Run to verify failure, implement the migration, provider boundary, nonce store and routes.**
- [ ] **Step 4: UI** - the voting section shows the disabled explanation when unavailable; with the fixture provider in dev it renders the approval ballot (max N).
- [ ] **Step 5: Run all voting tests, commit.**

---

### Task 8: Budget allocation and results publication

**Files:**
- Modify: `packages/contracts/src/participation.ts`, `apps/participation/src/results.ts`, `apps/participation/src/routes/results.ts`, `apps/web/src/app/participation/results/page.tsx`
- Test: `packages/contracts/test/participation.test.ts`, `apps/participation/test/integration/results.test.ts`

**Interfaces:**
- Produces: `allocateBudget(proposals, budgetCents)` pure function returning `{ selected, unselected, totalCents, ordered }`; `POST /participation/cycles/:id/results { expectedVersion }` computes and stores the snapshot, `POST .../results/publish`, `GET /public/participation/cycles/:id/results`.

- [ ] **Step 1: Failing unit tests** - exact budget; tie on votes broken by cost then submission then reference; a non-fitting proposal is skipped and a cheaper later one funded; empty list; never exceeds the budget.
- [ ] **Step 2: Run, implement, rerun.**
- [ ] **Step 3: Failing integration tests** - publish requires the permission; results reflect ballots; recompute equals the snapshot or fails; public results only after publication; another tenant 404.
- [ ] **Step 4: Results page + catalogs.**
- [ ] **Step 5: Commit.**

---

### Task 9: Assembly records

**Files:**
- Create: `packages/contracts/src/assembly.ts`, `apps/participation/migrations/006_assembly.sql`, `apps/participation/src/assemblies.ts`, `apps/participation/src/routes/assemblies.ts`
- Test: `packages/contracts/test/assembly.test.ts`, `apps/participation/test/integration/assemblies.test.ts`

**Interfaces:**
- Produces: meeting/agenda/motion/version/voting-record schemas and the CRUD + publication routes (`assembly:manage` for writes; public routes in Task 10).
- `assembly_voting_records` are aggregate only (`outcome`, `votesFor`, `votesAgainst`, `abstentions`, `recordedAt`, `publishedAt`); no per-member table is created.

- [ ] **Step 1: Failing tests** - create meeting, agenda items ordered, motion versions append-only (amendment keeps the previous version), voting record only for a published motion, counts non-negative, outcome enum, viewer 403, cross-tenant 404, published meeting visible.
- [ ] **Step 2: Run, implement migration + service + routes, rerun.**
- [ ] **Step 3: Commit.**

---

### Task 10: Public assembly pages and management UI

**Files:**
- Create: `apps/participation/src/routes/public-assembly.ts`, `apps/web/src/app/assemblies/page.tsx`, `apps/web/src/app/assemblies/[id]/page.tsx`, `apps/web/src/app/assemblies/manage/page.tsx`, `apps/web/src/app/assemblies/[id]/manage/page.tsx`, `apps/web/src/components/assembly-board.tsx`
- Modify: catalogs, navigation, `domain-labels.ts` (`meetingType`, `meetingStatus`, `motionStatus`, `voteOutcome`)
- Test: `apps/web/e2e/assemblies.spec.ts`

- [ ] **Step 1: Failing public integration tests** - only published/completed/archived meetings are public; agenda and motions follow the meeting; a voting record is public only with `published_at`; minutes link only public documents; drafts 404.
- [ ] **Step 2: Run, implement, rerun.**
- [ ] **Step 3: Failing E2E** - staff creates a meeting, agenda item and motion, records the outcome, publishes; a citizen sees the meeting, agenda, motion and result but no drafts or internal notes; an operator cannot manage meetings.
- [ ] **Step 4: Implement UI + catalogs, run E2E + parity, commit.**

---

### Task 11: Realtime, worker relay and audit events

**Files:**
- Modify: `packages/contracts/src/realtime.ts`, `apps/worker/src/{app,config,audit-consumer,outbox-relay}.ts`, `.env.example`, `compose.yaml`, `apps/worker/test/unit/topics.test.ts`
- Test: `apps/worker/test/unit/topics.test.ts`, `apps/participation/test/integration/outbox.test.ts`, `apps/realtime/test/integration/gateway.test.ts`

**Interfaces:**
- Produces: realtime topic `participation` (`participation:read`), `realtimeTopicFor` mapping for `participation.*` events, worker `participationRelayPool` from `PARTICIPATION_RELAY_DATABASE_URL`, and audit event types listed in the design.

- [ ] **Step 1: Failing unit test** - `realtimeTopicFor("participation.proposal.approved")` is `participation` (not `admin`).
- [ ] **Step 2: Run, implement the relay pool/config/topic mapping, rerun.**
- [ ] **Step 3: Integration** - a participation write inserts exactly one outbox row with the documented event type and payload (no ballot content, no internal notes); the relay marks it published; the realtime room receives a hint with no payload.
- [ ] **Step 4: Commit.**

---

### Task 12: Web management surfaces and navigation

**Files:**
- Modify: `apps/web/src/app/participation/page.tsx` (management entries), `apps/web/src/lib/navigation.ts`, `apps/web/src/app/globals.css`
- Test: `apps/web/e2e/participation-staff.spec.ts`

- [ ] **Step 1: Failing E2E** - a tenant admin sees manage/review/results links; an operator sees review only; a viewer sees none but can still open the public pages; links never appear for anonymous visitors.
- [ ] **Step 2: Implement the navigation gating and page entries.**
- [ ] **Step 3: Run and commit.**

---

### Task 13: Complete Playwright coverage

**Files:**
- Modify: `apps/web/e2e/participation.spec.ts`, `apps/web/e2e/participation-staff.spec.ts`, `apps/web/e2e/assemblies.spec.ts`
- Test: the ten required flows:
  1. citizen discovers a cycle; 2. submits a proposal; 3. staff reviews/approves; 4. appears publicly (list + map link); 5. unauthorized staff cannot manage; 6. tenant B cannot access tenant A's proposal; 7. assembly published; 8. motions/voting records managed/published; 9. public pages expose no internal info; 10. responsive + RTL (ar-AE) with no overflow.

- [ ] **Step 1: Write the missing flows, keeping existing ones.**
- [ ] **Step 2: Run each spec; report actual results.**
- [ ] **Step 3: Commit.**

---

### Task 14: Documentation and final gates

**Files:**
- Create: `docs/architecture/participation.md`, `docs/architecture/permissions-participation.md` (or extend the existing docs), update `docs/operations/testing.md`, `README.md`, `docs/roadmap/municipal-platform-roadmap.md`, `DESIGN.md` (participation components), `apps/web/PRODUCT.md`.

- [ ] **Step 1: Document the service ownership, database, permissions matrix, API, voting identity boundary and limitations (no legal digital voting, no citizen identity, no roll-call).**
- [ ] **Step 2: Run every gate**: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `NODE_ENV=production npm run build`, `npm run e2e -w @civitas/web`, the terminology checker, a fresh-database migration run, and existing-volume compatibility.
- [ ] **Step 3: Fix regressions, then inspect the final diff for unrelated files, secrets or generated artifacts.**
- [ ] **Step 4: Commit and report the delivery summary (architecture, features, migrations/API, security guarantees, tests, limitations, PR URL, next phase).**
