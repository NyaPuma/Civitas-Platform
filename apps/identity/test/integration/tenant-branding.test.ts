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
import { getTenantBranding, updateTenantBranding } from "../../src/tenant-branding.ts";

describe.skipIf(!integrationEnabled)("tenant branding", () => {
  let test: IdentityTestApp;
  let tenantId: string;
  let actorId: string;
  let adminToken: string;
  let operatorToken: string;
  let betaAdminToken: string;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });
  afterAll(async () => { await test?.built.app.close(); });
  beforeEach(async () => {
    await resetIdentityTestDatabase();
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha", domain: "alpha.test", email: "admin@alpha.test",
    });
    tenantId = seeded.tenantId;
    actorId = seeded.userId;
    await addTenantUser(test.built.pool, tenantId, {
      email: "ops@alpha.test", role: "operator",
    });
    await seedTenantUser(test.built.pool, {
      slug: "beta", domain: "beta.test", email: "admin@beta.test",
    });
    adminToken = await login("alpha.test", "admin@alpha.test");
    operatorToken = await login("alpha.test", "ops@alpha.test");
    betaAdminToken = await login("beta.test", "admin@beta.test");
  });

  async function login(host: string, email: string): Promise<string> {
    const response = await test.built.app.inject({
      method: "POST", url: "/auth/login", headers: { host },
      payload: { email, password: TEST_PASSWORD },
    });
    return cookiesFrom(response).accessToken!;
  }

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("returns defaults when the tenant has no branding row", async () => {
    const branding = await getTenantBranding(test.built.pool, tenantId);
    expect(branding).toMatchObject({
      tenantId, accentColor: "#7a2530", surfaceTint: "#f6f1e6",
      fontKey: "hyperlegible", hasLogo: false, logoVersion: 0,
    });
  });

  it("persists an update and reads it back", async () => {
    const updated = await updateTenantBranding(test.built.pool, tenantId, actorId, {
      accentColor: "#35506b", fontKey: "source-serif",
    });
    expect(updated.accentColor).toBe("#35506b");
    expect(updated.fontKey).toBe("source-serif");
    expect((await getTenantBranding(test.built.pool, tenantId)).accentColor).toBe("#35506b");
  });

  it("lets a tenant admin update branding and reflects it on read", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { accentColor: "#35506b" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ accentColor: "#35506b" });

    const read = await test.built.app.inject({
      method: "GET", url: "/tenant/branding", headers: auth(adminToken),
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ accentColor: "#35506b" });
  });

  it("rejects a non-admin", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(operatorToken), "content-type": "application/json" },
      payload: { accentColor: "#35506b" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects an unreadable accent with the measured ratio", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { accentColor: "#ffd400" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toMatch(/contrast/i);
  });

  it("rejects logo alt text outside the logo endpoint", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { logoAlt: "Municipal crest" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toMatch(/\/tenant\/branding\/logo/);
  });

  it("never reaches another tenant", async () => {
    await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(betaAdminToken), "content-type": "application/json" },
      payload: { accentColor: "#2f5d50" },
    });
    const alpha = await test.built.app.inject({
      method: "GET", url: "/tenant/branding", headers: auth(adminToken),
    });
    expect(alpha.json().accentColor).toBe("#7a2530");
  });
});
