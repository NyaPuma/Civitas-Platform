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

async function seedZoningLayer(
  pool: Pool,
  tenant: TenantFixture,
): Promise<{ layerId: string; jobId: string }> {
  return withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, actorId: tenant.userId },
    async (client) => {
      const layer = await client.query<{ id: string }>(
        `INSERT INTO layers (tenant_id, slug, name, category, created_by)
         VALUES ($1, 'zoning', 'Municipal zoning', 'territorial', $2)
         RETURNING id`,
        [tenant.tenantId, tenant.userId],
      );
      const layerId = layer.rows[0]!.id;
      const job = await client.query<{ id: string }>(
        `INSERT INTO import_jobs
           (tenant_id, layer_id, source_name, spool_path, checksum_sha256,
            bytes, created_by, status)
         VALUES ($1, $2, 'zoning.geojson', '/dev/null', 'fixture', 0, $3, 'completed')
         RETURNING id`,
        [tenant.tenantId, layerId, tenant.userId],
      );
      return { layerId, jobId: job.rows[0]!.id };
    },
  );
}

async function seedProjectedFeature(
  pool: Pool,
  tenant: TenantFixture,
  layerId: string,
  jobId: string,
  geometry:
    | { kind: "envelope"; bounds: [number, number, number, number] }
    | { kind: "point"; x: number; y: number },
  properties: Record<string, unknown>,
): Promise<void> {
  await withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, actorId: tenant.userId },
    async (client) => {
      if (geometry.kind === "envelope") {
        const [xmin, ymin, xmax, ymax] = geometry.bounds;
        await client.query(
          `INSERT INTO layer_features
             (tenant_id, layer_id, import_job_id, geometry, properties)
           VALUES ($1, $2, $3,
                   ST_Transform(ST_SetSRID(ST_MakeEnvelope($4, $5, $6, $7, 3763), 3763), 4326),
                   $8)`,
          [tenant.tenantId, layerId, jobId, xmin, ymin, xmax, ymax, properties],
        );
      } else {
        await client.query(
          `INSERT INTO layer_features
             (tenant_id, layer_id, import_job_id, geometry, properties)
           VALUES ($1, $2, $3,
                   ST_Transform(ST_SetSRID(ST_MakePoint($4, $5), 3763), 4326),
                   $6)`,
          [tenant.tenantId, layerId, jobId, geometry.x, geometry.y, properties],
        );
      }
    },
  );
}

async function seedRisk(
  pool: Pool,
  tenant: TenantFixture,
  input: {
    name: string;
    status: "draft" | "published" | "archived";
    bounds: [number, number, number, number];
    probability?: number;
    severity?: number;
    exposure?: number;
  },
): Promise<string> {
  return withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, actorId: tenant.userId },
    async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO risks
           (tenant_id, name, category, probability, severity, exposure, status, geometry, created_by)
         VALUES ($1, $2, 'flood', $3, $4, $5, $6,
                 ST_Transform(ST_SetSRID(ST_MakeEnvelope($7, $8, $9, $10, 3763), 3763), 4326),
                 $11)
         RETURNING id`,
        [
          tenant.tenantId,
          input.name,
          input.probability ?? 3,
          input.severity ?? 4,
          input.exposure ?? 3,
          input.status,
          ...input.bounds,
          tenant.userId,
        ],
      );
      return result.rows[0]!.id;
    },
  );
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
    expect(response.statusCode).toBe(201);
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

  it("computes EPSG:3763 metrics, layer overlaps and risk overlaps", async () => {
    const { layerId, jobId } = await seedZoningLayer(test.built.pool, test.alpha);
    // Left half: 50 m x 100 m = 5 000 m² (50 % of the polygon).
    await seedProjectedFeature(
      test.built.pool,
      test.alpha,
      layerId,
      jobId,
      {
        kind: "envelope",
        bounds: [
          SQUARE_3763.xmin,
          SQUARE_3763.ymin,
          SQUARE_3763.xmin + 50,
          SQUARE_3763.ymax,
        ],
      },
      { name: "Urban core" },
    );
    // A point feature inside has zero areal overlap and must not appear.
    await seedProjectedFeature(
      test.built.pool,
      test.alpha,
      layerId,
      jobId,
      { kind: "point", x: -40000, y: 164650 },
      { name: "Bench" },
    );
    await seedRisk(test.built.pool, test.alpha, {
      name: "Flood zone",
      status: "published",
      bounds: [
        SQUARE_3763.xmin,
        SQUARE_3763.ymin,
        SQUARE_3763.xmax,
        SQUARE_3763.ymax,
      ],
    });
    await seedRisk(test.built.pool, test.alpha, {
      name: "Retired flood zone",
      status: "archived",
      bounds: [
        SQUARE_3763.xmin,
        SQUARE_3763.ymin,
        SQUARE_3763.xmax,
        SQUARE_3763.ymax,
      ],
    });
    // Another tenant's risk covering the same location must never leak in.
    await seedRisk(test.built.pool, beta, {
      name: "Beta flood zone",
      status: "published",
      bounds: [
        SQUARE_3763.xmin,
        SQUARE_3763.ymin,
        SQUARE_3763.xmax,
        SQUARE_3763.ymax,
      ],
    });

    const created = await createAssessment();
    expect(created.reference).toMatch(/^TA-\d{4}-[0-9A-F]{8}$/);
    expect(created.status).toBe("completed");
    expect(created.version).toBe(1);
    expect(created.areaM2).toBeCloseTo(10000, 1);
    expect(created.areaHa).toBeCloseTo(1, 3);
    expect(created.layerIntersectionCount).toBe(1);
    expect(created.riskIntersectionCount).toBe(1);
    expect(created.centroid).toMatchObject({
      easting: expect.closeTo(-40000, 0),
      northing: expect.closeTo(164650, 0),
    });
    expect((created.centroid as { lon: number }).lon).toBeCloseTo(-8.61, 2);
    expect((created.centroid as { lat: number }).lat).toBeCloseTo(41.15, 2);

    const analysis = created.analysis as {
      analysisVersion: number;
      layerIntersections: Array<Record<string, unknown>>;
      riskIntersections: Array<Record<string, unknown>>;
    };
    expect(analysis.analysisVersion).toBe(1);
    expect(analysis.layerIntersections).toHaveLength(1);
    expect(analysis.layerIntersections[0]).toMatchObject({
      layerSlug: "zoning",
      layerName: "Municipal zoning",
      layerCategory: "territorial",
      label: "Urban core",
    });
    expect(analysis.layerIntersections[0]!.areaM2).toBeCloseTo(5000, 1);
    expect(analysis.layerIntersections[0]!.percent).toBeCloseTo(50, 1);

    expect(analysis.riskIntersections).toHaveLength(1);
    expect(analysis.riskIntersections[0]).toMatchObject({
      name: "Flood zone",
      category: "flood",
      riskLevel: "high", // 3 x 4 x 3 = 36
    });
    expect(analysis.riskIntersections[0]!.areaM2).toBeCloseTo(10000, 1);
    expect(analysis.riskIntersections[0]!.percent).toBeCloseTo(100, 1);

    const events = await outboxEvents(test.alpha);
    expect(events.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.created",
    ]);
    expect(events[0]!.payload).toMatchObject({
      tenantId: test.alpha.tenantId,
      eventType: "geospatial.territorial-assessment.created",
      aggregate: { type: "territorial_assessment", id: created.id, version: 1 },
      data: { status: "completed" },
    });
  });

  it("rejects self-intersecting, tiny and non-areal polygons", async () => {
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
  });

  it("lists summaries, serves detail and isolates tenants", async () => {
    const created = await createAssessment();
    const detail = await test.built.app.inject({
      method: "GET",
      url: `/territorial-assessments/${created.id}`,
      headers: auth(alphaToken),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      id: created.id,
      title: "Riverside site analysis",
      notes: null,
    });
    expect((detail.json() as { geometry: unknown }).geometry).toBeTruthy();
    expect((detail.json() as { analysis: unknown }).analysis).toBeTruthy();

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

    const betaDetail = await test.built.app.inject({
      method: "GET",
      url: `/territorial-assessments/${created.id}`,
      headers: auth(betaToken),
    });
    expect(betaDetail.statusCode).toBe(404);

    const betaUpdate = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${created.id}`,
      headers: auth(betaToken),
      payload: { status: "reviewed", expectedVersion: 1 },
    });
    expect(betaUpdate.statusCode).toBe(404);
  });

  it("enforces the review workflow and optimistic concurrency", async () => {
    const created = await createAssessment();
    const id = created.id as string;

    const reviewed = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: { status: "reviewed", notes: "Checked against zoning plan", expectedVersion: 1 },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json()).toMatchObject({
      status: "reviewed",
      notes: "Checked against zoning plan",
      version: 2,
    });

    const archived = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: { status: "archived", expectedVersion: 2 },
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toMatchObject({ status: "archived", version: 3 });

    const reopen = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: { status: "reviewed", expectedVersion: 3 },
    });
    expect(reopen.statusCode).toBe(409);

    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/territorial-assessments/${id}`,
      headers: auth(alphaToken),
      payload: { notes: "Stale write", expectedVersion: 2 },
    });
    expect(stale.statusCode).toBe(409);

    const events = await outboxEvents(test.alpha);
    expect(events.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.created",
      "geospatial.territorial-assessment.updated",
      "geospatial.territorial-assessment.updated",
    ]);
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
      payload: { status: "reviewed", expectedVersion: 1 },
    });
    expect(update.statusCode).toBe(403);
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
      const withoutContext = await client.query("SELECT id FROM territorial_assessments");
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
             (tenant_id, reference, title, area_m2,
              centroid_easting, centroid_northing, centroid_lon, centroid_lat,
              geometry, analysis, created_by)
           VALUES ($1, 'TA-2026-CROSS', 'Cross tenant', 100, 0, 0, 0, 0,
                   ST_SetSRID(ST_GeomFromGeoJSON($2::json), 4326),
                   '{"analysisVersion":1,"layerIntersections":[],"riskIntersections":[]}'::jsonb,
                   $3)`,
          [
            beta.tenantId,
            JSON.stringify(square),
            beta.userId,
          ],
        ),
      ).rejects.toThrow(/row-level security/);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    const afterPool = await test.built.pool.query("SELECT id FROM territorial_assessments");
    expect(afterPool.rowCount).toBe(0);
    expect(betaRows.id).not.toBe(alphaId);
  });
});
