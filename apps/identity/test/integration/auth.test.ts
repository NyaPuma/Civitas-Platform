import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  cookiesFrom,
  createIdentityTestApp,
  integrationEnabled,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  TEST_PASSWORD,
  type IdentityTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("identity authentication", () => {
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

  async function login(
    host: string,
    email: string,
    password = TEST_PASSWORD,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host, origin: `http://${host}:3000` },
      payload: { email, password },
    });
  }

  it("signs in a member on the matching tenant host", async () => {
    await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    const response = await login("alpha.test", "admin@alpha.test");
    expect(response.statusCode).toBe(200);
    const body = response.json() as { tenantSlug: string; tenantId: string; role: string };
    expect(body.tenantSlug).toBe("alpha");
    expect(body.role).toBe("tenant_admin");
    const cookies = cookiesFrom(response);
    expect(cookies.accessToken).toBeTruthy();
    expect(cookies.refreshToken).toBeTruthy();
    const claims = await test.built.verifyToken(cookies.accessToken!);
    expect(claims.tid).toBe(body.tenantId);
    expect(claims.perms).toContain("incidents:read");
  });

  it("rejects a wrong password without revealing which factor failed", async () => {
    await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    const wrongPassword = await login("alpha.test", "admin@alpha.test", "wrong password");
    expect(wrongPassword.statusCode).toBe(401);
    const unknownUser = await login("alpha.test", "ghost@alpha.test");
    expect(unknownUser.statusCode).toBe(401);
    expect(unknownUser.json()).toEqual(wrongPassword.json());
  });

  it("rejects valid credentials on another tenant's host", async () => {
    await seedTenantUser(test.built.pool, { slug: "alpha", domain: "alpha.test", email: "admin@alpha.test" });
    await seedTenantUser(test.built.pool, { slug: "beta", domain: "beta.test", email: "admin@beta.test" });
    const response = await login("beta.test", "admin@alpha.test");
    expect(response.statusCode).toBe(401);
  });

  it("rejects unknown hosts instead of falling back to a default tenant", async () => {
    await seedTenantUser(test.built.pool, { slug: "alpha", domain: "alpha.test", email: "admin@alpha.test" });
    const response = await login("unknown.test", "admin@alpha.test");
    expect(response.statusCode).toBe(401);
  });

  it("rejects a suspended tenant", async () => {
    await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
      tenantStatus: "suspended",
    });
    const response = await login("alpha.test", "admin@alpha.test");
    expect(response.statusCode).toBe(403);
  });

  it("rejects a disallowed origin", async () => {
    await seedTenantUser(test.built.pool, { slug: "alpha", domain: "alpha.test", email: "admin@alpha.test" });
    const response = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test", origin: "http://evil.example" },
      payload: { email: "admin@alpha.test", password: TEST_PASSWORD },
    });
    expect(response.statusCode).toBe(403);
  });

  it("returns the live session and stops when membership is revoked", async () => {
    const seeded = await seedTenantUser(test.built.pool, { slug: "alpha", domain: "alpha.test", email: "admin@alpha.test" });
    const cookies = cookiesFrom(await login("alpha.test", "admin@alpha.test"));
    const me = await test.built.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${cookies.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    await test.built.pool.query(
      "DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2",
      [seeded.tenantId, seeded.userId],
    );
    const revoked = await test.built.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${cookies.accessToken}` },
    });
    expect(revoked.statusCode).toBe(401);
  });

  it("rotates refresh tokens and rejects reuse of the old token", async () => {
    await seedTenantUser(test.built.pool, { slug: "alpha", domain: "alpha.test", email: "admin@alpha.test" });
    const cookies = cookiesFrom(await login("alpha.test", "admin@alpha.test"));
    const first = await test.built.app.inject({
      method: "POST",
      url: "/auth/refresh",
      headers: { cookie: `civitas_refresh=${cookies.refreshToken}` },
    });
    expect(first.statusCode).toBe(200);
    const rotated = cookiesFrom(first);
    expect(rotated.refreshToken).toBeTruthy();
    expect(rotated.refreshToken).not.toBe(cookies.refreshToken);
    const reuse = await test.built.app.inject({
      method: "POST",
      url: "/auth/refresh",
      headers: { cookie: `civitas_refresh=${cookies.refreshToken}` },
    });
    expect(reuse.statusCode).toBe(401);
  });

  it("revokes the session on logout", async () => {
    await seedTenantUser(test.built.pool, { slug: "alpha", domain: "alpha.test", email: "admin@alpha.test" });
    const cookies = cookiesFrom(await login("alpha.test", "admin@alpha.test"));
    const logout = await test.built.app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie: `civitas_refresh=${cookies.refreshToken}` },
    });
    expect(logout.statusCode).toBe(204);
    const refresh = await test.built.app.inject({
      method: "POST",
      url: "/auth/refresh",
      headers: { cookie: `civitas_refresh=${cookies.refreshToken}` },
    });
    expect(refresh.statusCode).toBe(401);
  });

  it("resolves a known host and 404s an unknown one", async () => {
    await seedTenantUser(test.built.pool, { slug: "alpha", domain: "alpha.test", email: "admin@alpha.test" });
    const known = await test.built.app.inject({
      method: "GET",
      url: "/internal/tenants/resolve?host=alpha.test",
    });
    expect(known.statusCode).toBe(200);
    expect((known.json() as { slug: string }).slug).toBe("alpha");
    const unknown = await test.built.app.inject({
      method: "GET",
      url: "/internal/tenants/resolve?host=unknown.test",
    });
    expect(unknown.statusCode).toBe(404);
  });
});
