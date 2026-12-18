import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenantTransaction, type Pool } from "@civitas/db";
import {
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  newTenantFixture,
  resetGeospatialTestDatabase,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

// A 100 m x 100 m square near Porto in EPSG:3763, transformed to WGS84 for
// transfer. Its metric area is 10 000 m² and its centroid is (-40 000, 164 650).
const SQUARE_3763 = {
  xmin: -40050,
  ymin: 164600,
  xmax: -39950,
  ymax: 164700,
};

async function wgs84Envelope(
  pool: Pool,
  [xmin, ymin, xmax, ymax]: [number, number, number, number],
): Promise<{ type: "Polygon"; coordinates: number[][][] }> {
  const result = await pool.query<{ geometry: { type: "Polygon"; coordinates: number[][][] } }>(
    `SELECT ST_AsGeoJSON(
       ST_Transform(ST_SetSRID(ST_MakeEnvelope($1, $2, $3, $4, 3763), 3763), 4326)
     )::json AS geometry`,
    [xmin, ymin, xmax, ymax],
  );
  return result.rows[0]!.geometry;
}

describe.skipIf(!integrationEnabled)("territorial assessments", () => {
  let test: GeospatialTestApp;
  let beta: TenantFixture;
  let alphaToken: string;
  let betaToken: string;
  let square: { type: "Polygon"; coordinates: number[][][] };

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    test = await createGeospatialTestApp();
    beta = newTenantFixture();
    alphaToken = await tokenFor(test.keys, test.alpha);
    betaToken = await tokenFor(test.keys, beta);
    square = await wgs84Envelope(test.built.pool, [
      SQUARE_3763.xmin,
      SQUARE_3763.ymin,
      SQUARE_3763.xmax,
      SQUARE_3763.ymax,
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  async function createAssessment(
    body: Record<string, unknown> = {
      title: "Riverside site analysis",
      geometry: square,
    },
    token = alphaToken,
  ): Promise<Record<string, unknown>> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/territorial-assessments",
      headers: auth(token),
      payload: body,
    });
    expect(response.statusCode).toBe(202);
    return response.json() as Record<string, unknown>;
  }

  async function outboxEvents(tenant: TenantFixture) {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) => {
        const result = await client.query<{ event_type: string; payload: Record<string, unknown> }>(
          "SELECT event_type, payload FROM outbox ORDER BY occurred_at, event_type",
        );
        return result.rows;
      },
    );
  }

  async function assessmentCount(): Promise<number> {
    const result = await test.built.pool.query(
      "SELECT id FROM territorial_assessments",
    );
    return result.rowCount ?? 0;
  }

  /** Simulates the worker's terminal success so review can be exercised. */
  async function completeAnalysis(id: string): Promise<number> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<{ version: number }>(
          `UPDATE territorial_assessments
           SET area_m2 = 10000,
               centroid_easting = -40000, centroid_northing = 164650,
               centroid_lon = -8.61, centroid_lat = 41.15,
               analysis = '{"analysisVersion":1,"layerIntersections":[],"riskIntersections":[]}'::jsonb,
               analysis_status = 'completed', status = 'completed',
               analysis_completed_at = now(), version = version + 1
           WHERE id = $1 RETURNING version`,
          [id],
        );
        return result.rows[0]!.version;
      },
    );
  }

  it("returns 202 and persists the queued request with its durable event", async () => {
    const created = await createAssessment();
    expect(created.reference).toMatch(/^TA-\d{4}-[0-9A-F]{8}$/);
    expect(created).toMatchObject({
      analysisStatus: "queued",
      analysisError: null,
      status: null,
      areaM2: null,
      layerIntersectionCount: null,
    });

    const events = await outboxEvents(test.alpha);
    expect(events.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.analysis.requested",
    ]);
    expect(events[0]!.payload).toMatchObject({
      tenantId: test.alpha.tenantId,
      eventType: "geospatial.territorial-assessment.analysis.requested",
      aggregate: { type: "territorial_assessment", id: created.id, version: 1 },
      data: { assessmentId: created.id, generation: 1 },
    });

    const stored = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<{
          analysis: unknown;
          area_m2: number | null;
          analysis_status: string;
        }>(
          "SELECT analysis, area_m2, analysis_status FROM territorial_assessments WHERE id = $1",
          [created.id],
        );
        return result.rows[0]!;
      },
    );
    // The API validated the polygon but never ran the overlap analysis.
    expect(stored.analysis).toBeNull();
    expect(stored.area_m2).toBeNull();
    expect(stored.analysis_status).toBe("queued");

    // The scheduler queue row is committed with the request.
    const queue = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{ generation: number; lease_until: Date | null }>(
            "SELECT generation, lease_until FROM territorial_analysis_queue WHERE assessment_id = $1",
            [created.id],
          )
        ).rows[0],
    );
    expect(queue).toEqual({ generation: 1, lease_until: null });

    const detail = await test.built.app.inject({
      method: "GET",
      url: `/territorial-assessments/${created.id}`,
      headers: auth(alphaToken),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      id: created.id,
      analysisStatus: "queued",
      status: null,
      analysis: null,
      centroid: null,
    });
    expect((detail.json() as { geometry: unknown }).geometry).toBeTruthy();
  });

  it("rejects self-intersecting, tiny and non-areal polygons without persisting", async () => {
    const bowtie = {
      type: "Polygon",
      coordinates: [
        [
          [-8.7, 41.1],
          [-8.6, 41.2],
          [-8.6, 41.1],
          [-8.7, 41.2],
          [-8.7, 41.1],
        ],
      ],
    };
    const selfIntersecting = await test.built.app.inject({
      method: "POST",
      url: "/territorial-assessments",
      headers: auth(alphaToken),
      payload: { title: "Bowtie", geometry: bowtie },
    });
    expect(selfIntersecting.statusCode).toBe(400);

    const tiny = {
      type: "Polygon",
      coordinates: [
        [
          [-8.6, 41.1],
          [-8.5999999, 41.1],
          [-8.5999999, 41.1000001],
          [-8.6, 41.1000001],
          [-8.6, 41.1],
        ],
      ],
    };
    const tooSmall = await test.built.app.inject({
      method: "POST",
      url: "/territorial-assessments",
      headers: auth(alphaToken),
      payload: { title: "Tiny", geometry: tiny },
    });
    expect(tooSmall.statusCode).toBe(400);

    const point = await test.built.app.inject({
      method: "POST",
      url: "/territorial-assessments",
      headers: auth(alphaToken),
      payload: {
        title: "Not a polygon",
        geometry: { type: "Point", coordinates: [-8.6, 41.1] },
      },
    });
    expect(point.statusCode).toBe(400);

    expect(await assessmentCount()).toBe(0);
    expect(await outboxEvents(test.alpha)).toHaveLength(0);
  });

  it("lists summaries and isolates tenants across detail, review and retry", async () => {
    const created = await createAssessment();
    const list = await test.built.app.inject({
      method: "GET",
      url: "/territorial-assessments",
      headers: auth(alphaToken),
    });
    expect(list.statusCode).toBe(200);
    const items = (list.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: created.id, reference: created.reference });
    expect(items[0]).not.toHaveProperty("geometry");
    expect(items[0]).not.toHaveProperty("analysis");

    const betaList = await test.built.app.inject({
      method: "GET",
      url: "/territorial-assessments",
      headers: auth(betaToken),
    });
    expect((betaList.json() as { items: unknown[] }).items).toHaveLength(0);

    for (const request of [
      { method: "GET" as const, url: `/territorial-assessments/${created.id}` },
      {
        method: "PATCH" as const,
        url: `/territorial-assessments/${created.id}`,
        payload: { notes: "cross tenant", expectedVersion: 1 },
      },
      {
        method: "POST" as const,
        url: `/territorial-assessments/${created.id}/retry`,
        payload: { expectedVersion: 1 },
      },
    ]) {
      const response = await test.built.app.inject({
        ...request,
        headers: auth(betaToken),
      });
      expect(response.statusCode).toBe(404);
    }
  });

  it("keeps review gated on a completed analysis and preserves transitions", async () => {
    const created = await createAssessment();
    const id = created.id as string;

    const early = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: { status: "reviewed", expectedVersion: 1 },
    });
    expect(early.statusCode).toBe(409);

    const completedVersion = await completeAnalysis(id);
    const reviewed = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: {
        status: "reviewed",
        notes: "Checked against zoning plan",
        expectedVersion: completedVersion,
      },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json()).toMatchObject({
      status: "reviewed",
      analysisStatus: "completed",
      notes: "Checked against zoning plan",
    });
    const reviewedVersion = (reviewed.json() as { version: number }).version;

    const archived = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: { status: "archived", expectedVersion: reviewedVersion },
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toMatchObject({ status: "archived" });

    const reopen = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: {
        status: "reviewed",
        expectedVersion: (archived.json() as { version: number }).version,
      },
    });
    expect(reopen.statusCode).toBe(409);

    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: { notes: "Stale write", expectedVersion: reviewedVersion },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("allows viewers to read but not write", async () => {
    const created = await createAssessment();
    const viewerToken = await tokenFor(
      test.keys,
      test.alpha,
      ["territorial:read"],
      "viewer",
    );
    const list = await test.built.app.inject({
      method: "GET",
      url: "/territorial-assessments",
      headers: auth(viewerToken),
    });
    expect(list.statusCode).toBe(200);

    const create = await test.built.app.inject({
      method: "POST",
      url: "/territorial-assessments",
      headers: auth(viewerToken),
      payload: { title: "Viewer attempt", geometry: square },
    });
    expect(create.statusCode).toBe(403);

    const update = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${created.id}`,
      headers: auth(viewerToken),
      payload: { notes: "viewer", expectedVersion: 1 },
    });
    expect(update.statusCode).toBe(403);

    const retry = await test.built.app.inject({
      method: "POST",
      url: `/territorial-assessments/${created.id}/retry`,
      headers: auth(viewerToken),
      payload: { expectedVersion: 1 },
    });
    expect(retry.statusCode).toBe(403);
  });

  it("retries only failed analyses under a new generation", async () => {
    const created = await createAssessment();
    const id = created.id as string;

    const notFailed = await test.built.app.inject({
      method: "POST",
      url: `/territorial-assessments/${id}/retry`,
      headers: auth(alphaToken),
      payload: { expectedVersion: 1 },
    });
    expect(notFailed.statusCode).toBe(409);

    await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET analysis_status = 'failed', analysis_error = 'Analysis timed out'
           WHERE id = $1`,
          [id],
        );
      },
    );

    const retried = await test.built.app.inject({
      method: "POST",
      url: `/territorial-assessments/${id}/retry`,
      headers: auth(alphaToken),
      payload: { expectedVersion: 1 },
    });
    expect(retried.statusCode).toBe(202);
    expect(retried.json()).toMatchObject({
      analysisStatus: "queued",
      analysisError: null,
      version: 2,
    });

    const events = await outboxEvents(test.alpha);
    expect(events.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.analysis.requested",
      "geospatial.territorial-assessment.analysis.requested",
    ]);
    expect(events[1]!.payload).toMatchObject({
      aggregate: { id, version: 2 },
      data: { assessmentId: id, generation: 2 },
    });
    const queueGeneration = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{ generation: number }>(
            "SELECT generation FROM territorial_analysis_queue WHERE assessment_id = $1",
            [id],
          )
        ).rows[0]?.generation,
    );
    expect(queueGeneration).toBe(2);

    const staleRetry = await test.built.app.inject({
      method: "POST",
      url: `/territorial-assessments/${id}/retry`,
      headers: auth(alphaToken),
      payload: { expectedVersion: 1 },
    });
    expect(staleRetry.statusCode).toBe(409);
  });

  it("isolates rows with row-level security", async () => {
    const created = await createAssessment();
    const alphaId = created.id as string;
    const betaRows = await createAssessment(
      { title: "Beta site", geometry: square },
      betaToken,
    );

    const client = await test.built.pool.connect();
    try {
      const withoutContext = await client.query(
        "SELECT id FROM territorial_assessments",
      );
      expect(withoutContext.rowCount).toBe(0);

      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [
        test.alpha.tenantId,
      ]);
      const withContext = await client.query<{ id: string }>(
        "SELECT id FROM territorial_assessments",
      );
      expect(withContext.rows.map((row) => row.id)).toEqual([alphaId]);

      await expect(
        client.query(
          `INSERT INTO territorial_assessments
             (tenant_id, reference, title, geometry, created_by,
              analysis_status)
           VALUES ($1, 'TA-2026-CROSS', 'Cross tenant',
                   ST_SetSRID(ST_GeomFromGeoJSON($2::json), 4326), $3,
                   'queued')`,
          [beta.tenantId, JSON.stringify(square), beta.userId],
        ),
      ).rejects.toThrow(/row-level security/);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    const afterPool = await test.built.pool.query(
      "SELECT id FROM territorial_assessments",
    );
    expect(afterPool.rowCount).toBe(0);
    expect(betaRows.id).not.toBe(alphaId);
  });
});
