import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createIdentityTestApp,
  integrationEnabled,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  type IdentityTestApp,
} from "../helpers.ts";
import { getTenantBranding, updateTenantBranding } from "../../src/tenant-branding.ts";

describe.skipIf(!integrationEnabled)("tenant branding storage", () => {
  let test: IdentityTestApp;
  let tenantId: string;
  let actorId: string;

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
  });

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
});
