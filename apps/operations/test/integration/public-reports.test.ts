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

const TRACKING_CODE_PATTERN =
  /^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/;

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
            tracking_code: string | null;
            also_seen_count: number;
            sla_due_at: Date | null;
            created_at: Date;
            version: number;
          }>(
            `SELECT title, description, type, severity, status, source,
                    report_category, created_by, ST_X(geometry) AS geometry_lon,
                    tracking_code, also_seen_count, sla_due_at, created_at, version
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

  it("returns a tracking code and starts the default 72-hour SLA", async () => {
    const response = await postReport("alpha.test", "203.0.113.21");
    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      reference: string;
      trackingCode: string;
      merged: boolean;
    };
    expect(body.trackingCode).toMatch(TRACKING_CODE_PATTERN);
    expect(body.merged).toBe(false);

    const rows = await rowsFor(alpha);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.tracking_code).toBe(body.trackingCode);
    expect(row.also_seen_count).toBe(0);
    expect(row.sla_due_at).toBeInstanceOf(Date);
    const expectedSla = row.created_at.getTime() + 72 * 60 * 60 * 1000;
    expect(
      Math.abs(row.sla_due_at!.getTime() - expectedSla),
    ).toBeLessThan(5000);
  });

  it("merges a nearby duplicate and emits only an also-seen update", async () => {
    const firstResponse = await postReport("alpha.test", "203.0.113.31");
    const secondResponse = await postReport("alpha.test", "203.0.113.32", {
      ...VALID_PAYLOAD,
      text: "A second report with different free text",
      geometry: { lon: -8.8001, lat: 39.5001 },
    });
    expect(firstResponse.statusCode).toBe(201);
    expect(secondResponse.statusCode).toBe(201);
    const first = firstResponse.json() as {
      reference: string;
      trackingCode: string;
      merged: boolean;
    };
    const second = secondResponse.json() as {
      reference: string;
      trackingCode: string;
      merged: boolean;
    };
    expect(second).toMatchObject({
      reference: first.reference,
      trackingCode: first.trackingCode,
      merged: true,
    });

    const rows = await rowsFor(alpha);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      description: VALID_PAYLOAD.text,
      also_seen_count: 1,
      version: 1,
    });

    const audit = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) => {
        const history = await client.query("SELECT id FROM incident_history");
        const events = await client.query<{
          event_type: string;
          payload: {
            eventType: string;
            data: { changedFields?: string[] };
          };
        }>("SELECT event_type, payload FROM outbox");
        return { historyCount: history.rowCount, events: events.rows };
      },
    );
    expect(audit.historyCount).toBe(1);
    expect(
      audit.events.filter(
        (event) => event.event_type === "operations.incident.created",
      ),
    ).toHaveLength(1);
    const updates = audit.events.filter(
      (event) => event.event_type === "operations.incident.updated",
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]?.payload.data.changedFields).toEqual(["alsoSeen"]);
  });

  it("does not merge distant or different-category reports", async () => {
    const responses = [
      await postReport("alpha.test", "203.0.113.41"),
      await postReport("alpha.test", "203.0.113.42", {
        ...VALID_PAYLOAD,
        geometry: { lon: -8.803, lat: 39.5 },
      }),
      await postReport("alpha.test", "203.0.113.43", {
        ...VALID_PAYLOAD,
        category: "lighting",
      }),
    ];
    expect(responses.map((response) => response.statusCode)).toEqual([
      201, 201, 201,
    ]);
    const bodies = responses.map(
      (response) =>
        response.json() as { reference: string; merged: boolean },
    );
    expect(bodies.every((body) => body.merged === false)).toBe(true);
    expect(new Set(bodies.map((body) => body.reference)).size).toBe(3);
    expect(await rowsFor(alpha)).toHaveLength(3);
  });

  it("does not merge into a resolved report", async () => {
    const firstResponse = await postReport("alpha.test", "203.0.113.51");
    const first = firstResponse.json() as { reference: string };
    const resolved = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${first.reference}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "resolved", expectedVersion: 1 },
    });
    expect(resolved.statusCode).toBe(200);

    const secondResponse = await postReport("alpha.test", "203.0.113.52", {
      ...VALID_PAYLOAD,
      geometry: { lon: -8.8001, lat: 39.5001 },
    });
    expect(secondResponse.statusCode).toBe(201);
    const second = secondResponse.json() as {
      reference: string;
      merged: boolean;
    };
    expect(second.merged).toBe(false);
    expect(second.reference).not.toBe(first.reference);
    expect(await rowsFor(alpha)).toHaveLength(2);
  });

  it("does not merge into a report older than 30 days", async () => {
    const firstResponse = await postReport("alpha.test", "203.0.113.61");
    const first = firstResponse.json() as { reference: string };
    await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) => {
        await client.query(
          "UPDATE incidents SET created_at = now() - interval '31 days' WHERE id = $1",
          [first.reference],
        );
      },
    );

    const secondResponse = await postReport("alpha.test", "203.0.113.62", {
      ...VALID_PAYLOAD,
      geometry: { lon: -8.8001, lat: 39.5001 },
    });
    expect(secondResponse.statusCode).toBe(201);
    expect(secondResponse.json()).toMatchObject({ merged: false });
    expect(await rowsFor(alpha)).toHaveLength(2);
  });

  it("never absorbs a report into a staff-created incident", async () => {
    const staffResponse = await test.built.app.inject({
      method: "POST",
      url: "/incidents",
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: {
        title: "Staff pothole",
        type: "other",
        severity: "low",
        geometry: VALID_PAYLOAD.geometry,
      },
    });
    expect(staffResponse.statusCode).toBe(201);

    const publicResponse = await postReport(
      "alpha.test",
      "203.0.113.71",
      VALID_PAYLOAD,
    );
    expect(publicResponse.statusCode).toBe(201);
    expect(publicResponse.json()).toMatchObject({ merged: false });
    expect(await rowsFor(alpha)).toHaveLength(2);
  });

  it("does not deduplicate across tenants", async () => {
    const betaResponse = await postReport(
      "beta.test",
      "203.0.113.81",
      VALID_PAYLOAD,
    );
    const alphaResponse = await postReport(
      "alpha.test",
      "203.0.113.82",
      VALID_PAYLOAD,
    );
    expect(betaResponse.statusCode).toBe(201);
    expect(alphaResponse.statusCode).toBe(201);
    expect(alphaResponse.json()).toMatchObject({ merged: false });
    expect(await rowsFor(alpha)).toHaveLength(1);
    expect(await rowsFor(beta)).toHaveLength(1);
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
      // Keep each accepted report spatially distinct so deduplication does
      // not turn this rate-limit test into a merge test.
      const response = await postReport("alpha.test", ip, {
        ...VALID_PAYLOAD,
        geometry: { lon: -8.8 + attempt * 0.01, lat: 39.5 },
      });
      statuses.push(response.statusCode);
    }
    expect(statuses).toContain(429);
    const created = statuses.filter((status) => status === 201);
    expect(created.length).toBeLessThan(8);
    // Exactly the accepted requests produced rows; the 429s wrote nothing.
    expect(await rowsFor(alpha)).toHaveLength(created.length);

    // A different IP has its own bucket and is not blocked by the burst.
    const otherIp = await postReport("alpha.test", "203.0.113.14", {
      ...VALID_PAYLOAD,
      geometry: { lon: -8.7, lat: 39.5 },
    });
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
        {
          ...VALID_PAYLOAD,
          geometry: { lon: -8.8 + attempt * 0.01, lat: 39.5 },
        },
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
    const body = response.json() as {
      reference: string;
      trackingCode: string;
      merged: boolean;
    };
    expect(body.reference).toMatch(/^[0-9a-f-]{36}$/i);
    expect(body.trackingCode).toMatch(TRACKING_CODE_PATTERN);
    expect(body.merged).toBe(false);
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
