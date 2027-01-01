import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createIdentityTestApp,
  integrationEnabled,
  loginForTest,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  TEST_PASSWORD,
  type IdentityTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("platform operations registries", () => {
  let test: IdentityTestApp;
  let alphaId: string;
  let betaId: string;
  let platformHost: string;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetIdentityTestDatabase();
    platformHost = "control.test";
    await seedTenantUser(test.built.pool, {
      slug: "control",
      domain: platformHost,
      email: "platform@control.test",
      platformAdmin: true,
    });
    alphaId = (
      await seedTenantUser(test.built.pool, {
        slug: "alpha",
        domain: "alpha.test",
        email: "admin@alpha.test",
      })
    ).tenantId;
    betaId = (
      await seedTenantUser(test.built.pool, {
        slug: "beta",
        domain: "beta.test",
        email: "admin@beta.test",
      })
    ).tenantId;
  });

  async function platformToken(): Promise<string> {
    return loginForTest(test, platformHost, "platform@control.test");
  }
  const auth = async () => ({
    authorization: `Bearer ${await platformToken()}`,
  });

  it("lists all connector kinds disabled by default and upserts config", async () => {
    const headers = await auth();
    const list = await test.built.app.inject({
      method: "GET",
      url: "/platform/connectors",
      headers,
    });
    expect(list.statusCode).toBe(200);
    const items = (list.json() as { items: { kind: string; enabled: boolean }[] }).items;
    expect(items).toHaveLength(10);
    expect(items.every((i) => !i.enabled)).toBe(true);

    const updated = await test.built.app.inject({
      method: "PUT",
      url: "/platform/connectors",
      headers,
      payload: {
        kind: "gap_sms",
        enabled: true,
        baseUrl: "https://sms-gateway.example.test",
        notes: "Operator gateway",
      },
    });
    expect(updated.statusCode).toBe(200);
    const body = updated.json() as { kind: string; enabled: boolean; configured: boolean };
    expect(body.kind).toBe("gap_sms");
    expect(body.enabled).toBe(true);
    expect(body.configured).toBe(true);

    // Non-admin staff cannot read the registry.
    const memberLogin = await loginForTest(test, "alpha.test", "admin@alpha.test");
    const denied = await test.built.app.inject({
      method: "GET",
      url: "/platform/connectors",
      headers: { authorization: `Bearer ${memberLogin}` },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("creates federation agreements and answers internal checks fail-closed", async () => {
    const headers = await auth();
    const created = await test.built.app.inject({
      method: "POST",
      url: "/platform/federation/agreements",
      headers,
      payload: {
        grantorTenantId: alphaId,
        granteeTenantId: betaId,
        resources: ["resources"],
      },
    });
    expect(created.statusCode).toBe(201);
    const agreement = created.json() as { id: string; status: string };
    expect(agreement.status).toBe("active");

    const duplicate = await test.built.app.inject({
      method: "POST",
      url: "/platform/federation/agreements",
      headers,
      payload: {
        grantorTenantId: alphaId,
        granteeTenantId: betaId,
        resources: ["layers"],
      },
    });
    expect(duplicate.statusCode).toBe(409);

    const allowed = await test.built.app.inject({
      method: "GET",
      url: `/internal/federation/check?grantorId=${alphaId}&granteeId=${betaId}&resource=resources`,
    });
    expect((allowed.json() as { allowed: boolean }).allowed).toBe(true);

    const wrongResource = await test.built.app.inject({
      method: "GET",
      url: `/internal/federation/check?grantorId=${alphaId}&granteeId=${betaId}&resource=layers`,
    });
    expect((wrongResource.json() as { allowed: boolean }).allowed).toBe(false);

    const reversed = await test.built.app.inject({
      method: "GET",
      url: `/internal/federation/check?grantorId=${betaId}&granteeId=${alphaId}&resource=resources`,
    });
    expect((reversed.json() as { allowed: boolean }).allowed).toBe(false);

    const suspended = await test.built.app.inject({
      method: "PATCH",
      url: `/platform/federation/agreements/${agreement.id}`,
      headers,
      payload: { status: "suspended" },
    });
    expect(suspended.statusCode).toBe(200);

    const afterSuspend = await test.built.app.inject({
      method: "GET",
      url: `/internal/federation/check?grantorId=${alphaId}&granteeId=${betaId}&resource=resources`,
    });
    expect((afterSuspend.json() as { allowed: boolean }).allowed).toBe(false);
  });

  it("registers NIS2 platform incidents through their lifecycle", async () => {
    const headers = await auth();
    const created = await test.built.app.inject({
      method: "POST",
      url: "/platform/incidents",
      headers,
      payload: {
        title: "Suspicious login burst",
        severity: "medium",
        summary: "Credential stuffing attempts against platform admins.",
      },
    });
    expect(created.statusCode).toBe(201);
    const incident = created.json() as { id: string; status: string; detectedAt: string };
    expect(incident.status).toBe("detected");

    const notified = await test.built.app.inject({
      method: "PATCH",
      url: `/platform/incidents/${incident.id}`,
      headers,
      payload: { status: "notified", notifiedAt: new Date().toISOString() },
    });
    expect(notified.statusCode).toBe(200);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/platform/incidents",
      headers,
    });
    const items = (list.json() as { items: { title: string; status: string }[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]?.status).toBe("notified");
    expect(TEST_PASSWORD.length).toBeGreaterThan(0);
  });
});
