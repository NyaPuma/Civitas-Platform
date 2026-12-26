import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PublicIncidentTracking } from "@civitas/contracts";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  resetOperationsTestDatabase,
  seedIncident,
  tokenFor,
  type OperationsTestApp,
  type TenantFixture,
} from "../helpers.ts";

const VALID_PAYLOAD = {
  category: "pothole",
  text: "Deep pothole by the bridge",
  geometry: { lon: -8.8, lat: 39.5 },
};

const FORBIDDEN_TRACKING_KEYS = [
  "description",
  "title",
  "geometry",
  "actorUserId",
  "location",
];

function expectSanitized(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) expectSanitized(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value)) {
    expect(FORBIDDEN_TRACKING_KEYS).not.toContain(key);
    expectSanitized(nested);
  }
}

describe.skipIf(!integrationEnabled)("operations public tracking", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    alpha = newTenantFixture();
    beta = newTenantFixture();
    test = await createOperationsTestApp({
      resolveTenant: async (host) => {
        if (host === "alpha.test") {
          return { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" };
        }
        if (host === "beta.test") {
          return { tenantId: beta.tenantId, status: "active", slug: "beta", name: "Beta" };
        }
        return null;
      },
    });
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
    alpha = newTenantFixture();
    beta = newTenantFixture();
    alphaToken = await tokenFor(test.keys, alpha);
  });

  async function createReport(
    host = "alpha.test",
    ip = "203.0.113.101",
  ): Promise<{ reference: string; trackingCode: string; merged: boolean }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/public/reports",
      headers: { host },
      remoteAddress: ip,
      payload: VALID_PAYLOAD,
    });
    expect(response.statusCode).toBe(201);
    return response.json() as {
      reference: string;
      trackingCode: string;
      merged: boolean;
    };
  }

  function track(host: string, code: string, ip = "203.0.113.101") {
    return test.built.app.inject({
      method: "GET",
      url: `/public/incidents/track?code=${encodeURIComponent(code)}`,
      headers: { host },
      remoteAddress: ip,
    });
  }

  async function updateStatus(
    id: string,
    status: "active" | "resolved",
    expectedVersion: number,
  ) {
    return test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${id}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status, expectedVersion },
    });
  }

  it("tracks each lifecycle stage with a sanitized timeline", async () => {
    const report = await createReport();
    const reportedResponse = await track("alpha.test", report.trackingCode);
    expect(reportedResponse.statusCode).toBe(200);
    const reported = reportedResponse.json() as PublicIncidentTracking;
    expect(reported).toMatchObject({
      category: "pothole",
      status: "reported",
      acceptedAt: null,
      resolvedAt: null,
      alsoSeenCount: 0,
    });
    expect(reported.slaDueAt).toEqual(expect.any(String));
    expect(reported.timeline.map((step) => step.status)).toEqual([
      "submitted",
    ]);
    expectSanitized(reported);

    expect((await updateStatus(report.reference, "active", 1)).statusCode).toBe(
      200,
    );
    const activeResponse = await track("alpha.test", report.trackingCode);
    expect(activeResponse.statusCode).toBe(200);
    const active = activeResponse.json() as PublicIncidentTracking;
    expect(active.status).toBe("active");
    expect(active.acceptedAt).toEqual(expect.any(String));
    expect(active.resolvedAt).toBeNull();
    expect(active.timeline.map((step) => step.status)).toEqual([
      "submitted",
      "accepted",
    ]);
    expectSanitized(active);

    expect(
      (await updateStatus(report.reference, "resolved", 2)).statusCode,
    ).toBe(200);
    const resolvedResponse = await track("alpha.test", report.trackingCode);
    expect(resolvedResponse.statusCode).toBe(200);
    const resolved = resolvedResponse.json() as PublicIncidentTracking;
    expect(resolved.status).toBe("resolved");
    expect(resolved.resolvedAt).toEqual(expect.any(String));
    expect(resolved.timeline.map((step) => step.status)).toEqual([
      "submitted",
      "accepted",
      "resolved",
    ]);
    expectSanitized(resolved);
  });

  it("omits the accepted step after a direct reported-to-resolved jump", async () => {
    const report = await createReport();
    expect((await updateStatus(report.reference, "resolved", 1)).statusCode).toBe(
      200,
    );
    const response = await track("alpha.test", report.trackingCode);
    expect(response.statusCode).toBe(200);
    const body = response.json() as PublicIncidentTracking;
    expect(body.acceptedAt).toBeNull();
    expect(body.timeline.map((step) => step.status)).toEqual([
      "submitted",
      "resolved",
    ]);
    expectSanitized(body);
  });

  it("normalizes case and separators in the tracking code", async () => {
    const report = await createReport();
    const response = await track(
      "alpha.test",
      report.trackingCode.toLowerCase().replaceAll("-", ""),
    );
    expect(response.statusCode).toBe(200);
    expect((response.json() as PublicIncidentTracking).status).toBe("reported");
  });

  it("exposes the also-reported count without exposing report text", async () => {
    const first = await createReport();
    const duplicate = await test.built.app.inject({
      method: "POST",
      url: "/public/reports",
      headers: { host: "alpha.test" },
      remoteAddress: "203.0.113.102",
      payload: {
        ...VALID_PAYLOAD,
        geometry: { lon: -8.8001, lat: 39.5001 },
      },
    });
    expect(duplicate.statusCode).toBe(201);
    expect(duplicate.json()).toMatchObject({
      reference: first.reference,
      trackingCode: first.trackingCode,
      merged: true,
    });

    const response = await track("alpha.test", first.trackingCode);
    expect(response.statusCode).toBe(200);
    const body = response.json() as PublicIncidentTracking;
    expect(body.alsoSeenCount).toBe(1);
    expectSanitized(body);
  });

  it("returns one generic 404 for unknown, malformed, staff and foreign codes", async () => {
    const alphaReport = await createReport();
    const betaReport = await createReport("beta.test", "203.0.113.103");
    const staffId = await seedIncident(test.built.pool, alpha, "Staff incident");
    const responses = [
      await track("alpha.test", "0000-0000-0000-0000", "203.0.113.104"),
      await track("alpha.test", "not-a-code", "203.0.113.105"),
      await track("alpha.test", staffId, "203.0.113.106"),
      await track("alpha.test", betaReport.trackingCode, "203.0.113.107"),
    ];
    const expectedBody = responses[0]!.json();
    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual(expectedBody);
    }
    expect(alphaReport.trackingCode).toBeTruthy();
  });

  it("rate limits tracking lookups", async () => {
    const report = await createReport();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await track(
        "alpha.test",
        report.trackingCode,
        "203.0.113.108",
      );
      statuses.push(response.statusCode);
    }
    expect(statuses.slice(0, 5)).toEqual(Array(5).fill(200));
    expect(statuses[5]).toBe(429);
  });
});
