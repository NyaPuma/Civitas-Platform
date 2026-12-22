import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  resetOperationsTestDatabase,
  tokenFor,
  type OperationsTestApp,
  type TenantFixture,
} from "../helpers.ts";

const VALID_PAYLOAD = {
  category: "pothole",
  text: "Deep pothole by the bridge",
  geometry: { lon: -8.8, lat: 39.5 },
};

describe.skipIf(!integrationEnabled)("operations public reports", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp({
      // Burst capacity is max(5, limit/6): 5 per IP and 10 per tenant here,
      // so a single IP is rejected before any insert while a rotated
      // X-Forwarded-For still runs into the shared tenant cap.
      publicReportRateLimitPerMinute: 6,
      publicReportGlobalRateLimitPerMinute: 60,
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
    // Fresh tenants per test isolate the shared Redis buckets between tests.
    alpha = newTenantFixture();
    beta = newTenantFixture();
    alphaToken = await tokenFor(test.keys, alpha);
  });

  function postReport(
    host: string,
    ip: string,
    payload: Record<string, unknown> = VALID_PAYLOAD,
    forwardedFor?: string,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: "/public/reports",
      headers: {
        host,
        ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
      },
      remoteAddress: ip,
      payload,
    });
  }

  async function rowsFor(tenant: TenantFixture) {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) =>
        (
          await client.query<{
            title: string;
            description: string | null;
            type: string;
            severity: string;
            status: string;
            source: string;
            report_category: string | null;
            created_by: string;
            geometry_lon: number | null;
          }>(
            `SELECT title, description, type, severity, status, source,
                    report_category, created_by, ST_X(geometry) AS geometry_lon
             FROM incidents ORDER BY created_at ASC`,
          )
        ).rows,
    );
  }

  function listedReferences(pinsBody: unknown): string[] {
    return (pinsBody as { items: Array<{ reference: string }> }).items.map(
      (item) => item.reference,
    );
  }

  it("creates a moderated staff-only report with canonical stored values", async () => {
    const response = await postReport("alpha.test", "203.0.113.11");
    expect(response.statusCode).toBe(201);
    const body = response.json() as { reference: string };
    expect(body.reference).toMatch(
      /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i,
    );

    const rows = await rowsFor(alpha);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "Public report: pothole",
      description: "Deep pothole by the bridge",
      type: "other",
      severity: "low",
      status: "reported",
      source: "public_report",
      report_category: "pothole",
      created_by: SYSTEM_ACTOR_ID,
      geometry_lon: -8.8,
    });
    expect(await rowsFor(beta)).toHaveLength(0);

    // Staff can see it in the operational list with the canonical values.
    const staffList = await test.built.app.inject({
      method: "GET",
      url: "/incidents",
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    expect(staffList.statusCode).toBe(200);
    const items = (staffList.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: body.reference,
      source: "public_report",
      reportCategory: "pothole",
      type: "other",
      severity: "low",
      status: "reported",
    });

    // The public projection hides it while reported...
    const hidden = await test.built.app.inject({
      method: "GET",
      url: "/public-incidents",
      headers: { host: "alpha.test" },
    });
    expect(listedReferences(hidden.json())).not.toContain(body.reference);

    // ...and shows it only after staff accept it.
    const accepted = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${body.reference}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "active", expectedVersion: 1 },
    });
    expect(accepted.statusCode).toBe(200);
    const shown = await test.built.app.inject({
      method: "GET",
      url: "/public-incidents",
      headers: { host: "alpha.test" },
    });
    expect(listedReferences(shown.json())).toContain(body.reference);
    const pin = (shown.json() as { items: Array<Record<string, unknown>> }).items[0]!;
    expect(Object.keys(pin).sort()).toEqual(
      ["geometry", "reference", "severity", "status", "type", "updatedAt"].sort(),
    );
  });

  it("fails closed with 404 on an unknown host and writes nothing", async () => {
    const response = await postReport("unknown.test", "203.0.113.12");
    expect(response.statusCode).toBe(404);
    expect(await rowsFor(alpha)).toHaveLength(0);
    expect(await rowsFor(beta)).toHaveLength(0);
  });

  it("rate limits a burst per tenant and IP before any extra insert", async () => {
    const ip = "203.0.113.13";
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await postReport("alpha.test", ip);
      statuses.push(response.statusCode);
    }
    expect(statuses).toContain(429);
    const created = statuses.filter((status) => status === 201);
    expect(created.length).toBeLessThan(8);
    // Exactly the accepted requests produced rows; the 429s wrote nothing.
    expect(await rowsFor(alpha)).toHaveLength(created.length);

    // A different IP has its own bucket and is not blocked by the burst.
    const otherIp = await postReport("alpha.test", "203.0.113.14");
    expect(otherIp.statusCode).toBe(201);
  });

  it("caps a burst that rotates x-forwarded-for at the tenant-wide limit", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 15; attempt += 1) {
      // Only the rightmost hop is the address the trusted proxy saw. A fixed
      // leftmost entry plus a rotating rightmost one would pin every attempt
      // to one per-IP bucket under the old leftmost identity.
      const response = await postReport(
        "alpha.test",
        `203.0.113.${100 + attempt}`,
        VALID_PAYLOAD,
        `198.51.100.1, 203.0.113.${100 + attempt}`,
      );
      statuses.push(response.statusCode);
    }

    // The tenant-wide bucket holds 10, so rotation cannot buy more than that
    // and every rejection wrote nothing.
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
    expect(statuses).toContain(429);
    const created = statuses.filter((status) => status === 201).length;
    expect(created).toBeLessThan(15);
    expect(await rowsFor(alpha)).toHaveLength(created);

    // A normal single client on another tenant is not blocked.
    const normal = await postReport("beta.test", "203.0.113.200");
    expect(normal.statusCode).toBe(201);
  });

  it("silently drops a filled honeypot with a success-shaped response", async () => {
    const response = await postReport("alpha.test", "203.0.113.15", {
      ...VALID_PAYLOAD,
      honeypot: "https://spam.example.invalid",
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { reference: string };
    expect(body.reference).toMatch(/^[0-9a-f-]{36}$/i);
    expect(await rowsFor(alpha)).toHaveLength(0);
  });

  it("rejects invalid categories and geometry with 400 and no row", async () => {
    const badCategory = await postReport("alpha.test", "203.0.113.16", {
      ...VALID_PAYLOAD,
      category: "not-a-category",
    });
    expect(badCategory.statusCode).toBe(400);

    const badGeometry = await postReport("alpha.test", "203.0.113.17", {
      ...VALID_PAYLOAD,
      geometry: { lon: 999, lat: 39.5 },
    });
    expect(badGeometry.statusCode).toBe(400);

    const missingGeometry = await postReport("alpha.test", "203.0.113.18", {
      category: "pothole",
    });
    expect(missingGeometry.statusCode).toBe(400);

    expect(await rowsFor(alpha)).toHaveLength(0);
  });
});
