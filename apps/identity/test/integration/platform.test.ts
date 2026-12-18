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

const PROVISION_BODY = {
  name: "New Municipality",
  slug: "newtown",
  domain: "newtown.test",
  adminEmail: "admin@newtown.test",
  adminDisplayName: "Newtown Admin",
  adminPassword: "a-strong-dev-password",
};

describe.skipIf(!integrationEnabled)("tenant provisioning", () => {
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

  async function platformToken(): Promise<string> {
    await seedTenantUser(test.built.pool, {
      slug: "control",
      domain: "control.test",
      email: "platform@control.test",
      platformAdmin: true,
    });
    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "control.test" },
      payload: { email: "platform@control.test", password: TEST_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    return cookiesFrom(login).accessToken!;
  }

  it("provisions a tenant, its domain and an admin who can sign in", async () => {
    const token = await platformToken();
    const response = await test.built.app.inject({
      method: "POST",
      url: "/platform/tenants",
      headers: { authorization: `Bearer ${token}` },
      payload: PROVISION_BODY,
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { tenantId: string; domain: string };
    expect(body.domain).toBe("newtown.test");

    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "newtown.test" },
      payload: { email: "admin@newtown.test", password: PROVISION_BODY.adminPassword },
    });
    expect(login.statusCode).toBe(200);
    expect((login.json() as { tenantId: string }).tenantId).toBe(body.tenantId);
  });

  it("rejects a non-platform administrator", async () => {
    await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    const login = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: "alpha.test" },
      payload: { email: "admin@alpha.test", password: TEST_PASSWORD },
    });
    const token = cookiesFrom(login).accessToken!;
    const response = await test.built.app.inject({
      method: "POST",
      url: "/platform/tenants",
      headers: { authorization: `Bearer ${token}` },
      payload: PROVISION_BODY,
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects unauthenticated provisioning", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/platform/tenants",
      payload: PROVISION_BODY,
    });
    expect(response.statusCode).toBe(401);
  });

  it("rejects duplicate tenants and invalid domains", async () => {
    const token = await platformToken();
    const first = await test.built.app.inject({
      method: "POST",
      url: "/platform/tenants",
      headers: { authorization: `Bearer ${token}` },
      payload: PROVISION_BODY,
    });
    expect(first.statusCode).toBe(201);
    const duplicate = await test.built.app.inject({
      method: "POST",
      url: "/platform/tenants",
      headers: { authorization: `Bearer ${token}` },
      payload: PROVISION_BODY,
    });
    expect(duplicate.statusCode).toBe(409);
    const invalid = await test.built.app.inject({
      method: "POST",
      url: "/platform/tenants",
      headers: { authorization: `Bearer ${token}` },
      payload: { ...PROVISION_BODY, slug: "other", domain: "not a domain" },
    });
    expect(invalid.statusCode).toBe(400);
  });
});
