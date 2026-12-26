import { randomUUID } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenantTransaction } from "@civitas/db";
import { permissionsForRole } from "@civitas/contracts";
import { connectRedis } from "@civitas/service-kit";
import type { HostTenant } from "@civitas/tenancy";
import {
  createParticipationTestApp,
  integrationEnabled,
  migrateParticipationTestDatabase,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
} from "../helpers.ts";
import { startStubIdp, type StubIdp, type StubIdpIdentity } from "../stub-idp.ts";
import { hashEligibilityKey } from "../../src/voter-identity.ts";

const PEPPER = "test-voter-login-pepper";
const CLIENT_ID = "voter-client";
const CLIENT_SECRET = "stub-client-secret";
const REDIRECT_URI = "https://participation.test/voter/callback";
const ELIGIBLE_NIF = "123456789";

// Unique per call, namespaced per run: quota buckets are keyed by IP (and
// persist in Redis), so two phases must never share an address by chance.
const ipRun = 1 + Math.floor(Math.random() * 254);
let ipCounter = 0;
function randomIp(): string {
  ipCounter += 1;
  return `198.51.${ipRun}.${(ipCounter % 250) + 1}`;
}

describe.skipIf(!integrationEnabled)("voter login flow", () => {
  let test: ParticipationTestApp;
  let stub: StubIdp;
  let adminToken: string;

  const resolveTenant = async (host: string): Promise<HostTenant | null> => {
    if (!test) return null;
    if (host === "alpha.test") {
      return { tenantId: test.alpha.tenantId, status: "active", name: "Alpha" };
    }
    return null;
  };

  const voterOidc = () => ({
    issuer: stub.issuer,
    audience: CLIENT_ID,
    jwksUrl: stub.jwksUrl,
    authUrl: stub.authUrl,
    tokenUrl: stub.tokenUrl,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: REDIRECT_URI,
    eligibilityClaim: "nif",
    hashPepper: PEPPER,
  });

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    stub = await startStubIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
    test = await createParticipationTestApp({
      resolveTenant,
      voterOidc: voterOidc(),
    });
    adminToken = await tokenFor(test.keys, test.alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
    await stub?.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = (token = adminToken) => ({
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  });

  async function createCycle(status = "voting"): Promise<string> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(),
      payload: {
        name: "OP 2027",
        description: "Orçamento participativo",
        year: 2027,
        budgetCents: 10_000_000,
        minProposalCents: 100_000,
        maxProposalCents: 500_000,
        submissionOpensAt: "2027-01-01T00:00:00.000Z",
        submissionClosesAt: "2027-02-01T00:00:00.000Z",
        reviewClosesAt: "2027-02-15T00:00:00.000Z",
        votingOpensAt: "2027-03-01T00:00:00.000Z",
        votingClosesAt: "2027-03-31T00:00:00.000Z",
      },
    });
    expect(response.statusCode).toBe(201);
    const cycle = response.json() as { id: string };
    if (status !== "draft") {
      await withTenantTransaction(
        test.built.pool,
        { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
        async (client) => {
          await client.query(
            "UPDATE budget_cycles SET status = $2 WHERE id = $1",
            [cycle.id, status],
          );
        },
      );
    }
    return cycle.id;
  }

  async function seedProposal(cycleId: string): Promise<string> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO proposals
             (tenant_id, cycle_id, reference, title, description, category,
              created_by, status, published_at)
           VALUES ($1, $2, $3, $4, $5, 'environment', $6, 'published', now())
           RETURNING id`,
          [
            test.alpha.tenantId,
            cycleId,
            `PB-2027-${randomUUID().slice(0, 8)}`,
            "More trees on the riverside avenue",
            "Plant native trees along the riverside avenue so the walkway has shade.",
            test.alpha.userId,
          ],
        );
        return result.rows[0]!.id;
      },
    );
  }

  async function importRoll(cycleId: string, identifiers: string[]): Promise<void> {
    const response = await test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycleId}/eligibility/imports`,
      headers: auth(),
      payload: { identifiers },
    });
    expect(response.statusCode).toBe(201);
  }

  function loginRequest(
    app: FastifyInstance,
    cycleId: string,
    returnTo: string,
    ip: string,
  ): Promise<LightMyRequestResponse> {
    return app.inject({
      method: "GET",
      url: `/public/voter/login?cycleId=${cycleId}&returnTo=${encodeURIComponent(returnTo)}`,
      headers: { host: "alpha.test", "x-forwarded-for": ip },
    });
  }

  /**
   * Drives the browser side of the flow: the service login redirect is
   * fetched against the real stub IdP, which redirects back to the service
   * callback; the callback itself is then injected into the built app.
   */
  async function completeLogin(
    cycleId: string,
    identity: StubIdpIdentity,
    options: { returnTo?: string; app?: FastifyInstance } = {},
  ): Promise<{ callback: LightMyRequestResponse; callbackUrl: URL; login: LightMyRequestResponse }> {
    const app = options.app ?? test.built.app;
    const returnTo =
      options.returnTo ?? `https://alpha.test/participation/${cycleId}`;
    stub.setIdentity(identity);
    const login = await loginRequest(app, cycleId, returnTo, randomIp());
    expect(login.statusCode, "login redirect").toBe(302);
    const authorize = stub.authorizeUrl(login.headers.location as string);
    const idpResponse = await fetch(authorize, { redirect: "manual" });
    expect(idpResponse.status, "stub authorize").toBe(302);
    const callbackUrl = new URL(idpResponse.headers.get("location")!);
    const callback = await app.inject({
      method: "GET",
      url: `${callbackUrl.pathname}${callbackUrl.search}`,
      headers: { "x-forwarded-for": randomIp() },
    });
    return { callback, callbackUrl, login };
  }

  function cast(
    nonce: string,
    proposal: string,
    cycleId: string,
  ): Promise<LightMyRequestResponse> {
    return test.built.app.inject({
      method: "POST",
      url: `/cycles/${cycleId}/ballots`,
      headers: { host: "alpha.test", "content-type": "application/json" },
      payload: { nonce, choices: [proposal] },
    });
  }

  async function registryHashes(): Promise<string[]> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{ subject_hash: string }>(
            "SELECT subject_hash FROM voter_registry ORDER BY subject_hash",
          )
        ).rows.map((row) => row.subject_hash),
    );
  }

  async function countRows(table: string): Promise<number> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM ${table}`,
        );
        return Number(result.rows[0]!.count);
      },
    );
  }

  function votingState(app: FastifyInstance, cycleId: string) {
    return app.inject({
      method: "GET",
      url: `/cycles/${cycleId}/voting`,
      headers: { host: "alpha.test" },
    });
  }

  it("completes login -> callback -> nonce -> ballot and keys the registry on the eligibility HMAC", async () => {
    const cycleId = await createCycle();
    const proposal = await seedProposal(cycleId);
    await importRoll(cycleId, [ELIGIBLE_NIF]);

    const state = await votingState(test.built.app, cycleId);
    expect(state.json()).toMatchObject({
      identityMode: "oidc",
      votingEnabled: true,
    });

    const { callback, login } = await completeLogin(cycleId, {
      subject: "citizen-subject-1",
      claims: { nif: "123 456 789" },
    });
    const authorizeUrl = new URL(login.headers.location as string);
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe(stub.authUrl);

    expect(callback.statusCode).toBe(302);
    const location = new URL(callback.headers.location as string);
    expect(`${location.origin}${location.pathname}`).toBe(
      `https://alpha.test/participation/${cycleId}`,
    );
    const nonce = new URLSearchParams(location.hash.slice(1)).get("voterNonce");
    expect(nonce).toBeTruthy();

    const ballot = await cast(nonce!, proposal, cycleId);
    expect(ballot.statusCode).toBe(201);
    expect(await countRows("ballots")).toBe(1);
    expect(await registryHashes()).toEqual([
      hashEligibilityKey("nif", ELIGIBLE_NIF, PEPPER),
    ]);
    // The imported roll row is untouched by casting.
    expect(await countRows("voter_eligibility")).toBe(1);
  });

  it("rejects a second ballot for the same NIF under a different subject", async () => {
    const cycleId = await createCycle();
    const proposal = await seedProposal(cycleId);
    await importRoll(cycleId, [ELIGIBLE_NIF]);

    async function loginAndCast(subject: string) {
      const { callback } = await completeLogin(cycleId, {
        subject,
        claims: { nif: "123 456 789" },
      });
      const location = new URL(callback.headers.location as string);
      const nonce = new URLSearchParams(location.hash.slice(1)).get(
        "voterNonce",
      );
      expect(nonce, `login for ${subject}`).toBeTruthy();
      return cast(nonce!, proposal, cycleId);
    }

    expect((await loginAndCast("citizen-subject-1")).statusCode).toBe(201);

    // A second IdP subject carrying the same NIF is still eligible (the
    // roll keys on the NIF), so a nonce is issued — but the registry keys
    // on the eligibility hash, so the second cast is a duplicate.
    const second = await loginAndCast("citizen-subject-2");
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({
      error: { code: "ballot_duplicate" },
    });
    expect(await countRows("ballots")).toBe(1);
    expect(await registryHashes()).toEqual([
      hashEligibilityKey("nif", ELIGIBLE_NIF, PEPPER),
    ]);
  });

  it("does not reset duplicate prevention when the roll is imported again after a ballot", async () => {
    const cycleId = await createCycle();
    const proposal = await seedProposal(cycleId);
    await importRoll(cycleId, [ELIGIBLE_NIF]);

    const first = await completeLogin(cycleId, {
      subject: "citizen-subject-1",
      claims: { nif: "123456789" },
    });
    const firstLocation = new URL(first.callback.headers.location as string);
    const firstNonce = new URLSearchParams(
      firstLocation.hash.slice(1),
    ).get("voterNonce");
    expect((await cast(firstNonce!, proposal, cycleId)).statusCode).toBe(201);

    // Re-importing the same roll is a no-op for prevention: the registry
    // row from the first ballot still blocks the second cast.
    await importRoll(cycleId, [ELIGIBLE_NIF]);
    const second = await completeLogin(cycleId, {
      subject: "citizen-subject-3",
      claims: { nif: "123456789" },
    });
    const secondLocation = new URL(
      second.callback.headers.location as string,
    );
    const secondNonce = new URLSearchParams(
      secondLocation.hash.slice(1),
    ).get("voterNonce");
    expect(secondNonce).toBeTruthy();
    const duplicate = await cast(secondNonce!, proposal, cycleId);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({
      error: { code: "ballot_duplicate" },
    });
    expect(await countRows("ballots")).toBe(1);
    expect(await countRows("voter_eligibility")).toBe(1);
  });

  it("denies a citizen whose identifier is not on the roll and issues no nonce", async () => {
    const cycleId = await createCycle();
    const proposal = await seedProposal(cycleId);
    await importRoll(cycleId, ["987654321"]);

    const { callback } = await completeLogin(cycleId, {
      subject: "citizen-subject-2",
      claims: { nif: ELIGIBLE_NIF },
    });
    expect(callback.statusCode).toBe(302);
    const location = callback.headers.location as string;
    expect(location).toContain("#voting=denied");
    expect(location).not.toContain("voterNonce");

    const forged = await cast("a".repeat(43), proposal, cycleId);
    expect(forged.statusCode).toBe(409);
    expect(await countRows("ballots")).toBe(0);
    expect(await countRows("voter_registry")).toBe(0);
  });

  it("denies when the token carries no eligibility claim", async () => {
    const cycleId = await createCycle();
    await seedProposal(cycleId);
    await importRoll(cycleId, [ELIGIBLE_NIF]);

    const { callback } = await completeLogin(cycleId, {
      subject: "citizen-subject-3",
      claims: {},
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location as string).toContain("#voting=denied");
    expect(await countRows("ballots")).toBe(0);
    expect(await countRows("voter_registry")).toBe(0);
  });

  it("answers the generic error redirect for tampered, replayed and expired state", async () => {
    const cycleId = await createCycle();
    await importRoll(cycleId, [ELIGIBLE_NIF]);
    const returnTo = `https://alpha.test/participation/${cycleId}`;

    // Tampered state: never issued, so no return destination is known.
    const tampered = await test.built.app.inject({
      method: "GET",
      url: "/voter/callback?code=whatever&state=tampered-state",
      headers: { "x-forwarded-for": randomIp() },
    });
    expect(tampered.statusCode).toBe(302);
    expect(tampered.headers.location as string).toContain("#voting=error");
    expect(tampered.headers.location as string).not.toContain("voterNonce");

    // Replayed state: the first callback consumes it, the second fails.
    const first = await completeLogin(cycleId, {
      subject: "citizen-subject-4",
      claims: { nif: ELIGIBLE_NIF },
    });
    expect(first.callback.headers.location as string).toContain("#voterNonce=");
    const replay = await test.built.app.inject({
      method: "GET",
      url: `${first.callbackUrl.pathname}${first.callbackUrl.search}`,
      headers: { "x-forwarded-for": randomIp() },
    });
    expect(replay.statusCode).toBe(302);
    expect(replay.headers.location as string).toContain("#voting=error");

    // Expired state: the record is gone before the callback arrives.
    stub.setIdentity({
      subject: "citizen-subject-5",
      claims: { nif: ELIGIBLE_NIF },
    });
    const login = await loginRequest(
      test.built.app,
      cycleId,
      returnTo,
      randomIp(),
    );
    expect(login.statusCode).toBe(302);
    const state = new URL(login.headers.location as string).searchParams.get(
      "state",
    )!;
    const redis = await connectRedis(process.env.REDIS_URL!);
    try {
      await redis!.del(`participation:voter-login:${state}`);
    } finally {
      await redis?.quit();
    }
    const idpResponse = await fetch(stub.authorizeUrl(login.headers.location as string), {
      redirect: "manual",
    });
    const callbackUrl = new URL(idpResponse.headers.get("location")!);
    const expired = await test.built.app.inject({
      method: "GET",
      url: `${callbackUrl.pathname}${callbackUrl.search}`,
      headers: { "x-forwarded-for": randomIp() },
    });
    expect(expired.statusCode).toBe(302);
    expect(expired.headers.location as string).toContain("#voting=error");
  });

  it("refuses a foreign returnTo origin at login without contacting the IdP", async () => {
    const cycleId = await createCycle();
    for (const returnTo of [
      `https://evil.test/participation/${cycleId}`,
      `https://alpha.test@evil.test/participation/${cycleId}`,
      `https://beta.test/participation/${cycleId}`,
    ]) {
      const response = await loginRequest(
        test.built.app,
        cycleId,
        returnTo,
        randomIp(),
      );
      expect(response.statusCode, returnTo).toBe(404);
      expect(response.headers.location).toBeUndefined();
    }
  });

  it("refuses login for a cycle that is not voting or does not exist", async () => {
    const review = await createCycle("review");
    const notVoting = await loginRequest(
      test.built.app,
      review,
      `https://alpha.test/participation/${review}`,
      randomIp(),
    );
    expect(notVoting.statusCode).toBe(409);
    expect(notVoting.headers.location).toBeUndefined();

    const unknown = randomUUID();
    const missing = await loginRequest(
      test.built.app,
      unknown,
      `https://alpha.test/participation/${unknown}`,
      randomIp(),
    );
    expect(missing.statusCode).toBe(404);
    expect(missing.headers.location).toBeUndefined();
  });

  it("funnels the OIDC assertion endpoint through the same eligibility-checked issuance", async () => {
    const cycleId = await createCycle();
    const proposal = await seedProposal(cycleId);
    await importRoll(cycleId, [ELIGIBLE_NIF]);

    const assertion = await stub.signIdToken({
      subject: "direct-citizen",
      claims: { nif: "123 456 789" },
    });
    const issued = await test.built.app.inject({
      method: "POST",
      url: "/voter/assertion",
      headers: {
        host: "alpha.test",
        "content-type": "application/json",
        "x-forwarded-for": randomIp(),
      },
      payload: { assertion, cycleId },
    });
    expect(issued.statusCode).toBe(200);
    const { nonce } = issued.json() as { nonce: string };
    expect((await cast(nonce, proposal, cycleId)).statusCode).toBe(201);
    expect(await registryHashes()).toEqual([
      hashEligibilityKey("nif", ELIGIBLE_NIF, PEPPER),
    ]);

    const unlisted = await stub.signIdToken({
      subject: "direct-outsider",
      claims: { nif: "111222333" },
    });
    const denied = await test.built.app.inject({
      method: "POST",
      url: "/voter/assertion",
      headers: {
        host: "alpha.test",
        "content-type": "application/json",
        "x-forwarded-for": randomIp(),
      },
      payload: { assertion: unlisted, cycleId },
    });
    expect(denied.statusCode).toBe(403);
    expect(await countRows("ballots")).toBe(1);
  });

  it("answers 429 at the login and callback rate-limit boundary before writing state", async () => {
    const cycleId = await createCycle();
    await importRoll(cycleId, [ELIGIBLE_NIF]);
    const limited = await createParticipationTestApp({
      resolveTenant,
      voterOidc: voterOidc(),
      voterRateLimits: {
        loginPerMinute: 6,
        loginGlobalPerMinute: 600,
        assertionPerMinute: 6,
        assertionGlobalPerMinute: 600,
        callbackPerMinute: 6,
      },
    });
    try {
      const returnTo = `https://alpha.test/participation/${cycleId}`;
      const ip = randomIp();
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const response = await loginRequest(
          limited.built.app,
          cycleId,
          returnTo,
          ip,
        );
        statuses.push(response.statusCode);
        if (response.statusCode === 429) {
          expect(response.headers.location).toBeUndefined();
        }
      }
      // Token-bucket burst capacity for 6/minute is 5 (service-kit minimum).
      expect(statuses).toEqual([302, 302, 302, 302, 302, 429, 429, 429]);

      // Callback: fresh login per attempt, one shared callback IP. The
      // sixth callback is refused before its state is consumed.
      const callbackIp = randomIp();
      const callbackStatuses: number[] = [];
      for (let attempt = 0; attempt < 6; attempt += 1) {
        stub.setIdentity({
          subject: `limited-citizen-${attempt}`,
          claims: { nif: ELIGIBLE_NIF },
        });
        const login = await loginRequest(
          limited.built.app,
          cycleId,
          returnTo,
          randomIp(),
        );
        expect(login.statusCode).toBe(302);
        const idpResponse = await fetch(
          stub.authorizeUrl(login.headers.location as string),
          { redirect: "manual" },
        );
        const callbackUrl = new URL(idpResponse.headers.get("location")!);
        const callback = await limited.built.app.inject({
          method: "GET",
          url: `${callbackUrl.pathname}${callbackUrl.search}`,
          headers: { "x-forwarded-for": callbackIp },
        });
        callbackStatuses.push(callback.statusCode);
      }
      expect(callbackStatuses).toEqual([302, 302, 302, 302, 302, 429]);
    } finally {
      await limited.built.app.close();
    }
  });

  it("reports identityMode fixture and none without offering the OIDC login", async () => {
    const cycleId = await createCycle();

    const fixtureApp = await createParticipationTestApp({
      resolveTenant,
      allowFixtureIdentity: true,
    });
    try {
      const state = await votingState(fixtureApp.built.app, cycleId);
      expect(state.json()).toMatchObject({
        identityMode: "fixture",
        votingEnabled: true,
      });
      const login = await loginRequest(
        fixtureApp.built.app,
        cycleId,
        `https://alpha.test/participation/${cycleId}`,
        randomIp(),
      );
      expect(login.statusCode).toBe(503);
    } finally {
      await fixtureApp.built.app.close();
    }

    const unconfigured = await createParticipationTestApp({ resolveTenant });
    try {
      const state = await votingState(unconfigured.built.app, cycleId);
      expect(state.json()).toMatchObject({
        identityMode: "none",
        votingEnabled: false,
      });
    } finally {
      await unconfigured.built.app.close();
    }
  });
});
