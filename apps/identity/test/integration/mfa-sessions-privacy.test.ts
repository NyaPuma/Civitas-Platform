import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  cookiesFrom,
  createIdentityTestApp,
  integrationEnabled,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  addTenantUser,
  TEST_PASSWORD,
  type IdentityTestApp,
} from "../helpers.ts";
import { totpCode } from "../../src/totp.ts";

describe.skipIf(!integrationEnabled)("MFA, sessions, RGPD, API clients, domains", () => {
  let test: IdentityTestApp;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetIdentityTestDatabase();
  });

  async function login(host: string, email: string) {
    return test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host, origin: `http://${host}:3000` },
      payload: { email, password: TEST_PASSWORD },
    });
  }

  async function platformToken(userId: string, tenantId: string) {
    const signed = await test.built.signAccessToken({
      userId,
      tenantId,
      sessionId: randomUUID(),
      role: "tenant_admin",
      permissions: [],
    });
    return signed.token;
  }

  it("forces platform-admin MFA enrollment at login, then verifies on later logins", async () => {
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "root@alpha.test",
      platformAdmin: true,
    });

    const first = await login("alpha.test", "root@alpha.test");
    expect(first.statusCode).toBe(200);
    const pending = first.json() as {
      mfaRequired: boolean;
      enrollmentRequired: boolean;
      challengeToken: string;
      enrollmentSecret: string;
      otpauthUrl: string;
    };
    expect(pending.mfaRequired).toBe(true);
    expect(pending.enrollmentRequired).toBe(true);
    expect(pending.enrollmentSecret.length).toBeGreaterThanOrEqual(16);
    expect(cookiesFrom(first).accessToken).toBeNull();

    // Wrong code is rejected and counts toward the attempt limit.
    const wrong = await test.built.app.inject({
      method: "POST",
      url: "/auth/mfa/verify",
      headers: { host: "alpha.test", origin: "http://alpha.test:3000" },
      payload: { challengeToken: pending.challengeToken, code: "000000" },
    });
    expect(wrong.statusCode).toBe(401);

    const verified = await test.built.app.inject({
      method: "POST",
      url: "/auth/mfa/verify",
      headers: { host: "alpha.test", origin: "http://alpha.test:3000" },
      payload: {
        challengeToken: pending.challengeToken,
        code: totpCode(pending.enrollmentSecret),
      },
    });
    expect(verified.statusCode).toBe(200);
    const verifiedBody = verified.json() as { mfaEnabled: boolean };
    expect(verifiedBody.mfaEnabled).toBe(true);
    expect(cookiesFrom(verified).accessToken).toBeTruthy();
    void seeded;

    // Second login: verify mode (no new secret issued).
    const second = await login("alpha.test", "root@alpha.test");
    const pending2 = second.json() as {
      mfaRequired: boolean;
      enrollmentRequired: boolean;
      enrollmentSecret?: string;
    };
    expect(pending2.mfaRequired).toBe(true);
    expect(pending2.enrollmentRequired).toBe(false);
    expect(pending2.enrollmentSecret).toBeUndefined();
  });

  it("lets an operator enroll, enable and disable MFA via settings endpoints", async () => {
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "op@alpha.test",
      role: "operator",
    });
    const logged = await login("alpha.test", "op@alpha.test");
    expect(logged.statusCode).toBe(200);
    const token = cookiesFrom(logged).accessToken!;
    const auth = { authorization: `Bearer ${token}` };

    const status0 = await test.built.app.inject({
      method: "GET",
      url: "/auth/mfa/status",
      headers: auth,
    });
    expect(status0.json()).toEqual({ enabled: false });

    const setup = await test.built.app.inject({
      method: "POST",
      url: "/auth/mfa/setup",
      headers: { ...auth, origin: "http://alpha.test:3000" },
      payload: {},
    });
    expect(setup.statusCode).toBe(200);
    const secret = (setup.json() as { secret: string }).secret;

    const enableBad = await test.built.app.inject({
      method: "POST",
      url: "/auth/mfa/enable",
      headers: { ...auth, origin: "http://alpha.test:3000" },
      payload: { code: "000000" },
    });
    expect(enableBad.statusCode).toBe(401);

    const enable = await test.built.app.inject({
      method: "POST",
      url: "/auth/mfa/enable",
      headers: { ...auth, origin: "http://alpha.test:3000" },
      payload: { code: totpCode(secret) },
    });
    expect(enable.json()).toEqual({ enabled: true });

    const disableBadPassword = await test.built.app.inject({
      method: "POST",
      url: "/auth/mfa/disable",
      headers: { ...auth, origin: "http://alpha.test:3000" },
      payload: { password: "wrong", code: totpCode(secret) },
    });
    expect(disableBadPassword.statusCode).toBe(401);

    const disable = await test.built.app.inject({
      method: "POST",
      url: "/auth/mfa/disable",
      headers: { ...auth, origin: "http://alpha.test:3000" },
      payload: { password: TEST_PASSWORD, code: totpCode(secret) },
    });
    expect(disable.json()).toEqual({ enabled: false });
    void seeded;
  });

  it("lists sessions, revokes selectively, exports and erases the account (RGPD)", async () => {
    await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "op@alpha.test",
      role: "operator",
    });
    const first = await login("alpha.test", "op@alpha.test");
    const token1 = cookiesFrom(first).accessToken!;
    const second = await login("alpha.test", "op@alpha.test");
    const token2 = cookiesFrom(second).accessToken!;

    const list = await test.built.app.inject({
      method: "GET",
      url: "/auth/sessions",
      headers: { authorization: `Bearer ${token1}` },
    });
    expect(list.statusCode).toBe(200);
    const sessions = (list.json() as {
      items: Array<{ id: string; current: boolean }>;
    }).items;
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    const other = sessions.find((s) => !s.current)!;

    const revoke = await test.built.app.inject({
      method: "DELETE",
      url: `/auth/sessions/${other.id}`,
      headers: { authorization: `Bearer ${token1}` },
    });
    expect(revoke.statusCode).toBe(204);

    const afterRevoke = await test.built.app.inject({
      method: "GET",
      url: "/auth/sessions",
      headers: { authorization: `Bearer ${token1}` },
    });
    expect((afterRevoke.json() as { items: unknown[] }).items).toHaveLength(1);

    const exported = await test.built.app.inject({
      method: "GET",
      url: "/auth/me/export",
      headers: { authorization: `Bearer ${token1}` },
    });
    expect(exported.statusCode).toBe(200);
    const exportBody = exported.json() as {
      profile: { email: string } | null;
      memberships: unknown[];
    };
    expect(exportBody.profile?.email).toBe("op@alpha.test");
    expect(exportBody.memberships).toHaveLength(1);
    void token2;

    const eraseBad = await test.built.app.inject({
      method: "DELETE",
      url: "/auth/me",
      headers: { authorization: `Bearer ${token1}` },
      payload: { password: "wrong password" },
    });
    expect(eraseBad.statusCode).toBe(401);

    const erased = await test.built.app.inject({
      method: "DELETE",
      url: "/auth/me",
      headers: { authorization: `Bearer ${token1}` },
      payload: { password: TEST_PASSWORD },
    });
    expect(erased.statusCode).toBe(204);

    const relogin = await login("alpha.test", "op@alpha.test");
    expect(relogin.statusCode).toBe(401);
  });

  it("registers privacy requests only for the owning tenant admin", async () => {
    const alpha = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    const beta = await seedTenantUser(test.built.pool, {
      slug: "beta",
      domain: "beta.test",
      email: "admin@beta.test",
    });
    const alphaLogin = await login("alpha.test", "admin@alpha.test");
    const alphaToken = cookiesFrom(alphaLogin).accessToken!;
    const betaLogin = await login("beta.test", "admin@beta.test");
    const betaToken = cookiesFrom(betaLogin).accessToken!;

    const created = await test.built.app.inject({
      method: "POST",
      url: "/privacy-requests",
      headers: {
        authorization: `Bearer ${alphaToken}`,
        origin: "http://alpha.test:3000",
      },
      payload: { kind: "erasure", subjectEmail: "Citizen@Example.pt" },
    });
    expect(created.statusCode).toBe(201);
    const requestBody = created.json() as { id: string; subjectEmail: string; dueAt: string };
    expect(requestBody.subjectEmail).toBe("citizen@example.pt");
    expect(requestBody.dueAt).toBeTruthy();

    const betaList = await test.built.app.inject({
      method: "GET",
      url: "/privacy-requests",
      headers: { authorization: `Bearer ${betaToken}` },
    });
    expect((betaList.json() as { items: unknown[] }).items).toHaveLength(0);

    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/privacy-requests/${requestBody.id}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "in_progress", notes: "Requested documents from DPO." },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ status: "in_progress" });

    const crossUpdate = await test.built.app.inject({
      method: "PATCH",
      url: `/privacy-requests/${requestBody.id}`,
      headers: { authorization: `Bearer ${betaToken}` },
      payload: { status: "rejected" },
    });
    expect(crossUpdate.statusCode).toBe(404);
    void alpha.tenantId;
    void beta.tenantId;
  });

  it("issues OAuth2 client tokens limited to granted scopes", async () => {
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    await addTenantUser(test.built.pool, seeded.tenantId, {
      email: "op@alpha.test",
      role: "operator",
    });
    const logged = await login("alpha.test", "admin@alpha.test");
    const adminToken = cookiesFrom(logged).accessToken!;

    const created = await test.built.app.inject({
      method: "POST",
      url: "/api-clients",
      headers: {
        authorization: `Bearer ${adminToken}`,
        origin: "http://alpha.test:3000",
      },
      payload: { name: "Civic partner app", scopes: ["incidents:read", "content:read"] },
    });
    expect(created.statusCode).toBe(201);
    const client = created.json() as {
      id: string;
      clientId: string;
      clientSecret: string;
    };
    expect(client.clientId).toMatch(/^civ_/);
    expect(client.clientSecret.length).toBeGreaterThanOrEqual(32);

    const wrongSecret = await test.built.app.inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grantType: "client_credentials",
        clientId: client.clientId,
        clientSecret: "wrong-secret-value",
      },
    });
    expect(wrongSecret.statusCode).toBe(401);

    const tokenResponse = await test.built.app.inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grantType: "client_credentials",
        clientId: client.clientId,
        clientSecret: client.clientSecret,
        scope: "content:read incidents:write",
      },
    });
    expect(tokenResponse.statusCode).toBe(200);
    const tokenBody = tokenResponse.json() as {
      accessToken: string;
      tokenType: string;
      scope: string;
    };
    expect(tokenBody.tokenType).toBe("Bearer");
    expect(tokenBody.scope).toBe("content:read");
    const claims = await test.built.verifyToken(tokenBody.accessToken);
    expect(claims.tid).toBe(seeded.tenantId);
    expect(claims.perms).toEqual(["content:read"]);
  });

  it("manages custom domains: unverified domains do not resolve, verified do", async () => {
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "root@alpha.test",
      platformAdmin: true,
    });
    const token = await platformToken(seeded.userId, seeded.tenantId);
    const auth = { authorization: `Bearer ${token}` };

    const added = await test.built.app.inject({
      method: "POST",
      url: `/platform/tenants/${seeded.tenantId}/domains`,
      headers: auth,
      payload: { domain: "custom.alpha.test" },
    });
    expect(added.statusCode).toBe(201);
    const domainBody = added.json() as {
      domain: string;
      verified: boolean;
      verificationToken: string;
    };
    expect(domainBody.verified).toBe(false);
    expect(domainBody.verificationToken).toContain("_civitas-challenge=");

    const unresolved = await test.built.app.inject({
      method: "GET",
      url: "/internal/tenants/resolve?host=custom.alpha.test",
    });
    expect(unresolved.statusCode).toBe(404);

    const verifyNoDns = await test.built.app.inject({
      method: "POST",
      url: `/platform/tenants/${seeded.tenantId}/domains/custom.alpha.test/verify`,
      headers: auth,
      payload: {},
    });
    expect(verifyNoDns.statusCode).toBe(409);

    await test.built.pool.query(
      "UPDATE tenant_domains SET verified_at = now() WHERE domain = 'custom.alpha.test'",
    );
    const resolved = await test.built.app.inject({
      method: "GET",
      url: "/internal/tenants/resolve?host=custom.alpha.test",
    });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json()).toMatchObject({ tenantId: seeded.tenantId });
  });
});
