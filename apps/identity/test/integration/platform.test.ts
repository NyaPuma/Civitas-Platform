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

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000ffff03000006000557bfabd40000000049454e44ae426082",
  "hex",
);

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

  async function login(host: string, email: string): Promise<string> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host },
      payload: { email, password: TEST_PASSWORD },
    });
    expect(response.statusCode).toBe(200);
    return cookiesFrom(response).accessToken!;
  }

  async function platformToken(): Promise<string> {
    await seedTenantUser(test.built.pool, {
      slug: "control",
      domain: "control.test",
      email: "platform@control.test",
      platformAdmin: true,
    });
    return login("control.test", "platform@control.test");
  }

  async function seedTargetTenant(): Promise<string> {
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "target",
      domain: "target.test",
      email: "admin@target.test",
    });
    return seeded.tenantId;
  }

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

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

  it("lets a platform admin brand another tenant", async () => {
    const token = await platformToken();
    const targetTenantId = await seedTargetTenant();
    const response = await test.built.app.inject({
      method: "PUT",
      url: `/platform/tenants/${targetTenantId}/branding`,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: { surfaceTint: "#eef2f6" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      tenantId: targetTenantId,
      surfaceTint: "#eef2f6",
    });

    const read = await test.built.app.inject({
      method: "GET",
      url: `/platform/tenants/${targetTenantId}/branding`,
      headers: auth(token),
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ tenantId: targetTenantId, surfaceTint: "#eef2f6" });
  });

  it("rejects a non-platform member on the platform branding route", async () => {
    const targetTenantId = await seedTargetTenant();
    const adminToken = await login("target.test", "admin@target.test");
    const response = await test.built.app.inject({
      method: "PUT",
      url: `/platform/tenants/${targetTenantId}/branding`,
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { surfaceTint: "#eef2f6" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("lets a platform admin manage another tenant's logo", async () => {
    const token = await platformToken();
    const targetTenantId = await seedTargetTenant();
    const url = `/platform/tenants/${targetTenantId}/logo`;
    const upload = await test.built.app.inject({
      method: "PUT",
      url,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: {
        contentType: "image/png",
        altText: "Target municipality seal",
        dataBase64: PNG.toString("base64"),
      },
    });
    expect(upload.statusCode).toBe(200);
    expect(upload.json()).toMatchObject({
      tenantId: targetTenantId,
      hasLogo: true,
      logoAlt: "Target municipality seal",
      logoVersion: 1,
    });

    const removed = await test.built.app.inject({
      method: "DELETE",
      url,
      headers: auth(token),
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toMatchObject({
      tenantId: targetTenantId,
      hasLogo: false,
      logoAlt: null,
      logoVersion: 2,
    });
  });

  it("rejects a tenant admin on the platform logo route", async () => {
    const targetTenantId = await seedTargetTenant();
    const adminToken = await login("target.test", "admin@target.test");
    const url = `/platform/tenants/${targetTenantId}/logo`;
    const upload = await test.built.app.inject({
      method: "PUT",
      url,
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: {
        contentType: "image/png",
        altText: "Mine",
        dataBase64: PNG.toString("base64"),
      },
    });
    expect(upload.statusCode).toBe(403);
    const removed = await test.built.app.inject({
      method: "DELETE",
      url,
      headers: auth(adminToken),
    });
    expect(removed.statusCode).toBe(403);
  });

  it("returns 404 for an unknown tenant", async () => {
    const token = await platformToken();
    const unknown = crypto.randomUUID();
    for (const method of ["PUT", "GET"] as const) {
      const response = await test.built.app.inject({
        method,
        url: `/platform/tenants/${unknown}/branding`,
        headers: { ...auth(token), "content-type": "application/json" },
        ...(method === "PUT" ? { payload: { surfaceTint: "#eef2f6" } } : {}),
      });
      expect(response.statusCode).toBe(404);
    }
    const logo = await test.built.app.inject({
      method: "PUT",
      url: `/platform/tenants/${unknown}/logo`,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: {
        contentType: "image/png",
        altText: "Unknown",
        dataBase64: PNG.toString("base64"),
      },
    });
    expect(logo.statusCode).toBe(404);
    const logoRemoved = await test.built.app.inject({
      method: "DELETE",
      url: `/platform/tenants/${unknown}/logo`,
      headers: auth(token),
    });
    expect(logoRemoved.statusCode).toBe(404);
  });

  it("rejects logo alt text outside the logo endpoint", async () => {
    const token = await platformToken();
    const targetTenantId = await seedTargetTenant();
    const response = await test.built.app.inject({
      method: "PUT",
      url: `/platform/tenants/${targetTenantId}/branding`,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: { logoAlt: "Municipal crest" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toMatch(/\/tenant\/branding\/logo/);
  });

  it("rejects an unreadable accent with the measured ratio", async () => {
    const token = await platformToken();
    const targetTenantId = await seedTargetTenant();
    const response = await test.built.app.inject({
      method: "PUT",
      url: `/platform/tenants/${targetTenantId}/branding`,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: { accentColor: "#ffd400" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toMatch(/contrast/i);
  });

  it("checks contrast against the stored branding, not only the request", async () => {
    const token = await platformToken();
    const targetTenantId = await seedTargetTenant();
    const url = `/platform/tenants/${targetTenantId}/branding`;
    const first = await test.built.app.inject({
      method: "PUT",
      url,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: { accentColor: "#6f6f6f" },
    });
    expect(first.statusCode).toBe(200);
    // #7a2530 (the default accent) would pass on #999999; #6f6f6f, now stored,
    // does not, so this only fails if the guard ignores the stored row.
    const second = await test.built.app.inject({
      method: "PUT",
      url,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: { surfaceTint: "#999999" },
    });
    expect(second.statusCode).toBe(400);
    expect(second.json().error.message).toMatch(/contrast/i);
  });
});
