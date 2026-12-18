import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addTenantUser,
  cookiesFrom,
  createIdentityTestApp,
  integrationEnabled,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  TEST_PASSWORD,
  type IdentityTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("tenant member administration", () => {
  let test: IdentityTestApp;
  let tenantId: string;
  let adminId: string;
  let adminToken: string;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetIdentityTestDatabase();
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    tenantId = seeded.tenantId;
    adminId = seeded.userId;
    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "admin@alpha.test", password: TEST_PASSWORD },
    });
    adminToken = cookiesFrom(login).accessToken!;
  });

  const auth = (token = adminToken) => ({ authorization: `Bearer ${token}` });

  async function invite(
    body: Record<string, unknown>,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: "/members",
      headers: auth(),
      payload: body,
    });
  }

  it("invites a new account that can then sign in", async () => {
    const response = await invite({
      email: "op@alpha.test",
      displayName: "Operator",
      role: "operator",
      password: "a-long-dev-password",
    });
    expect(response.statusCode).toBe(201);
    expect((await response.json() as { role: string }).role).toBe("operator");
    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "op@alpha.test", password: "a-long-dev-password" },
    });
    expect(login.statusCode).toBe(200);
  });

  it("attaches an existing account without resetting its password", async () => {
    await seedTenantUser(test.built.pool, {
      slug: "beta",
      domain: "beta.test",
      email: "shared@beta.test",
    });
    const response = await invite({
      email: "shared@beta.test",
      role: "viewer",
    });
    expect(response.statusCode).toBe(201);
    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "shared@beta.test", password: TEST_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
  });

  it("requires a password for a brand new account", async () => {
    const response = await invite({ email: "new@alpha.test", role: "viewer" });
    expect(response.statusCode).toBe(400);
  });

  it("lists only the caller's tenant members", async () => {
    await seedTenantUser(test.built.pool, {
      slug: "beta",
      domain: "beta.test",
      email: "admin@beta.test",
    });
    const response = await test.built.app.inject({
      method: "GET",
      url: "/members",
      headers: auth(),
    });
    expect(response.statusCode).toBe(200);
    const items = (response.json() as { items: Array<{ email: string }> }).items;
    expect(items.map((item) => item.email)).toEqual(["admin@alpha.test"]);
  });

  it("rejects non-admin callers", async () => {
    await addTenantUser(test.built.pool, tenantId, {
      email: "operator@alpha.test",
      role: "operator",
    });
    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "operator@alpha.test", password: TEST_PASSWORD },
    });
    const token = cookiesFrom(login).accessToken!;
    const response = await test.built.app.inject({
      method: "GET",
      url: "/members",
      headers: auth(token),
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects a duplicate membership", async () => {
    await invite({ email: "op@alpha.test", role: "operator", password: "a-long-dev-password" });
    const duplicate = await invite({ email: "op@alpha.test", role: "viewer" });
    expect(duplicate.statusCode).toBe(409);
  });

  it("changes roles and protects the last administrator", async () => {
    const invited = await invite({
      email: "second@alpha.test",
      role: "operator",
      password: "a-long-dev-password",
    });
    const userId = (await invited.json() as { userId: string }).userId;

    const promoted = await test.built.app.inject({
      method: "PATCH",
      url: `/members/${userId}`,
      headers: auth(),
      payload: { role: "tenant_admin" },
    });
    expect(promoted.statusCode).toBe(200);
    expect((promoted.json() as { role: string }).role).toBe("tenant_admin");

    const selfDemotion = await test.built.app.inject({
      method: "PATCH",
      url: `/members/${adminId}`,
      headers: auth(),
      payload: { role: "viewer" },
    });
    expect(selfDemotion.statusCode).toBe(409);

    const demoteLastAdmin = await test.built.app.inject({
      method: "PATCH",
      url: `/members/${userId}`,
      headers: auth(),
      payload: { role: "viewer" },
    });
    expect(demoteLastAdmin.statusCode).toBe(200);
  });

  it("removes a member and revokes their access", async () => {
    const invited = await invite({
      email: "temp@alpha.test",
      role: "operator",
      password: "a-long-dev-password",
    });
    const userId = (await invited.json() as { userId: string }).userId;
    const removed = await test.built.app.inject({
      method: "DELETE",
      url: `/members/${userId}`,
      headers: auth(),
    });
    expect(removed.statusCode).toBe(204);
    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "temp@alpha.test", password: "a-long-dev-password" },
    });
    expect(login.statusCode).toBe(401);
  });

  it("writes an audit row for each administrative change", async () => {
    await invite({ email: "audited@alpha.test", role: "viewer", password: "a-long-dev-password" });
    const audit = await test.built.pool.query<{ action: string }>(
      "SELECT action FROM membership_audit ORDER BY created_at",
    );
    expect(audit.rows.map((row) => row.action)).toEqual(["invited"]);
  });
});
