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

describe.skipIf(!integrationEnabled)("tenant profile", () => {
  let test: IdentityTestApp;
  let tenantId: string;
  let adminToken: string;
  let operatorToken: string;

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
    await addTenantUser(test.built.pool, tenantId, {
      email: "ops@alpha.test",
      role: "operator",
    });
    const adminLogin = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "admin@alpha.test", password: TEST_PASSWORD },
    });
    adminToken = cookiesFrom(adminLogin).accessToken!;
    const operatorLogin = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "ops@alpha.test", password: TEST_PASSWORD },
    });
    operatorToken = cookiesFrom(operatorLogin).accessToken!;
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("reads and updates the caller's tenant profile", async () => {
    const initial = await test.built.app.inject({
      method: "GET",
      url: "/tenant/profile",
      headers: auth(operatorToken),
    });
    expect(initial.statusCode).toBe(200);
    expect((initial.json() as { emergencyPhone: string | null }).emergencyPhone).toBeNull();

    const updated = await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: auth(adminToken),
      payload: { emergencyPhone: "+351 210 000 000", email: "civil@alpha.test" },
    });
    expect(updated.statusCode).toBe(200);
    const profile = updated.json() as {
      tenantId: string;
      emergencyPhone: string;
      email: string;
    };
    expect(profile.tenantId).toBe(tenantId);
    expect(profile.emergencyPhone).toBe("+351 210 000 000");

    const reread = await test.built.app.inject({
      method: "GET",
      url: "/tenant/profile",
      headers: auth(adminToken),
    });
    expect((reread.json() as { email: string }).email).toBe("civil@alpha.test");
  });

  it("rejects updates from non-admins but allows reads", async () => {
    const read = await test.built.app.inject({
      method: "GET",
      url: "/tenant/profile",
      headers: auth(operatorToken),
    });
    expect(read.statusCode).toBe(200);
    const write = await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: auth(operatorToken),
      payload: { emergencyPhone: "112" },
    });
    expect(write.statusCode).toBe(403);
  });

  it("scopes the profile to the caller's tenant", async () => {
    await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: auth(adminToken),
      payload: { emergencyPhone: "+351 210 000 000" },
    });
    await seedTenantUser(test.built.pool, {
      slug: "beta",
      domain: "beta.test",
      email: "admin@beta.test",
    });
    const betaLogin = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "beta.test" },
      payload: { email: "admin@beta.test", password: TEST_PASSWORD },
    });
    const betaToken = cookiesFrom(betaLogin).accessToken!;
    const betaProfile = await test.built.app.inject({
      method: "GET",
      url: "/tenant/profile",
      headers: auth(betaToken),
    });
    expect((betaProfile.json() as { emergencyPhone: string | null }).emergencyPhone).toBeNull();
  });

  it("validates profile fields", async () => {
    const response = await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: auth(adminToken),
      payload: { email: "not-an-email" },
    });
    expect(response.statusCode).toBe(400);
  });

  it("exposes public contacts by host for active tenants only", async () => {
    await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: auth(adminToken),
      payload: {
        emergencyPhone: "+351 210 000 000",
        email: "civil@alpha.test",
        notes: "internal only note",
      },
    });
    const response = await test.built.app.inject({
      method: "GET",
      url: "/public/tenant-info",
      headers: { host: "alpha.test" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      name: string;
      emergencyPhone: string;
      notes?: string;
    };
    expect(body.name).toBe("alpha municipality");
    expect(body.emergencyPhone).toBe("+351 210 000 000");
    expect(body.notes).toBeUndefined();

    const unknown = await test.built.app.inject({
      method: "GET",
      url: "/public/tenant-info",
      headers: { host: "unknown.test" },
    });
    expect(unknown.statusCode).toBe(404);

    await test.built.pool.query(
      "UPDATE tenants SET status = 'suspended' WHERE id = $1",
      [tenantId],
    );
    const suspended = await test.built.app.inject({
      method: "GET",
      url: "/public/tenant-info",
      headers: { host: "alpha.test" },
    });
    expect(suspended.statusCode).toBe(404);
  });
});
