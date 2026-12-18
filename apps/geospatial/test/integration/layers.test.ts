import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { withTenantTransaction } from "@civitas/db";
import { eventEnvelopeSchema } from "@civitas/contracts";
import {
  SAMPLE_FEATURE,
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  newTenantFixture,
  resetGeospatialTestDatabase,
  seedFeature,
  seedImportJob,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("geospatial layers", () => {
  let test: GeospatialTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    test = await createGeospatialTestApp();
    alpha = newTenantFixture();
    beta = newTenantFixture();
    alphaToken = await tokenFor(test.keys, alpha);
    betaToken = await tokenFor(test.keys, beta);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  async function createLayer(token: string, slug: string): Promise<{ id: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/layers",
      headers: auth(token),
      payload: { slug, name: `Layer ${slug}` },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string };
  }

  it("creates and lists layers scoped to the caller's tenant", async () => {
    const layer = await createLayer(alphaToken, "parks");
    const list = await test.built.app.inject({
      method: "GET",
      url: "/layers",
      headers: auth(alphaToken),
    });
    expect(list.statusCode).toBe(200);
    expect(
      (list.json() as { items: Array<{ id: string }> }).items.map((item) => item.id),
    ).toEqual([layer.id]);

    const other = await test.built.app.inject({
      method: "GET",
      url: "/layers",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
    const crossRead = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}`,
      headers: auth(betaToken),
    });
    expect(crossRead.statusCode).toBe(404);
  });

  it("rejects a duplicate slug within a tenant but allows it across tenants", async () => {
    await createLayer(alphaToken, "parks");
    const duplicate = await test.built.app.inject({
      method: "POST",
      url: "/layers",
      headers: auth(alphaToken),
      payload: { slug: "parks", name: "Again" },
    });
    expect(duplicate.statusCode).toBe(409);
    await createLayer(betaToken, "parks");
  });

  it("returns only features inside the viewport", async () => {
    const layer = await createLayer(alphaToken, "parks");
    const job = await seedImportJob(test.built.pool, alpha, layer.id);
    await seedFeature(test.built.pool, alpha, layer.id, job, [-8.6, 41.1], {
      name: "inside",
    });
    await seedFeature(test.built.pool, alpha, layer.id, job, [-7.0, 40.0], {
      name: "outside",
    });
    const response = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}/features?bbox=-9,41,-8,42&zoom=12`,
      headers: auth(alphaToken),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      features: Array<{ properties: { name: string } }>;
    };
    expect(body.features.map((feature) => feature.properties.name)).toEqual([
      "inside",
    ]);
    const crossTenant = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}/features?bbox=-9,41,-8,42&zoom=12`,
      headers: auth(betaToken),
    });
    expect(crossTenant.statusCode).toBe(404);
  });

  it("serves vector tiles for the tenant only", async () => {
    const layer = await createLayer(alphaToken, "parks");
    const job = await seedImportJob(test.built.pool, alpha, layer.id);
    await seedFeature(test.built.pool, alpha, layer.id, job, [-8.6, 41.1]);
    const tile = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}/tiles/0/0/0`,
      headers: auth(alphaToken),
    });
    expect(tile.statusCode).toBe(200);
    expect(tile.headers["content-type"]).toContain(
      "application/vnd.mapbox-vector-tile",
    );
    expect(tile.rawPayload.length).toBeGreaterThan(0);

    const before = test.built.tileCache.stats();
    const repeat = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}/tiles/0/0/0`,
      headers: auth(alphaToken),
    });
    const after = test.built.tileCache.stats();
    expect(repeat.statusCode).toBe(200);
    expect(repeat.rawPayload.equals(tile.rawPayload)).toBe(true);
    expect(after.misses - before.misses).toBe(0);
    expect(after.hits - before.hits).toBe(1);

    const crossTenant = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}/tiles/0/0/0`,
      headers: auth(betaToken),
    });
    expect(crossTenant.statusCode).toBe(404);
    const invalidTile = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}/tiles/23/0/0`,
      headers: auth(alphaToken),
    });
    expect(invalidTile.statusCode).toBe(404);
  });

  it("rejects invalid viewport parameters and unauthenticated access", async () => {
    const layer = await createLayer(alphaToken, "parks");
    const invalid = await test.built.app.inject({
      method: "GET",
      url: `/layers/${layer.id}/features?bbox=0,0,1`,
      headers: auth(alphaToken),
    });
    expect(invalid.statusCode).toBe(400);
    const anonymous = await test.built.app.inject({
      method: "GET",
      url: "/layers",
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it("streams an NDJSON import to disk with provenance and an outbox event", async () => {
    const layer = await createLayer(alphaToken, "parks");
    const ndjson =
      [
        SAMPLE_FEATURE,
        {
          ...SAMPLE_FEATURE,
          id: "feature-2",
          geometry: { type: "Point", coordinates: [-8.5, 41.0] },
        },
      ]
        .map((feature) => JSON.stringify(feature))
        .join("\n") + "\n";
    const response = await test.built.app.inject({
      method: "POST",
      url: `/layers/${layer.id}/imports`,
      headers: {
        ...auth(alphaToken),
        "content-type": "application/x-ndjson",
        "x-source-name": "fixture.ndjson",
      },
      payload: ndjson,
    });
    expect(response.statusCode).toBe(202);
    const job = response.json() as {
      id: string;
      status: string;
      bytes: number;
      sourceName: string;
    };
    expect(job.status).toBe("queued");
    expect(job.bytes).toBe(Buffer.byteLength(ndjson));
    expect(job.sourceName).toBe("fixture.ndjson");

    const provenance = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) =>
        (
          await client.query<{ spool_path: string; checksum_sha256: string }>(
            "SELECT spool_path, checksum_sha256 FROM import_jobs WHERE id = $1",
            [job.id],
          )
        ).rows[0]!,
    );
    expect(provenance.checksum_sha256).toBe(
      createHash("sha256").update(ndjson).digest("hex"),
    );
    expect(await readFile(provenance.spool_path, "utf8")).toBe(ndjson);

    const events = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) =>
        (await client.query<{ payload: unknown }>("SELECT payload FROM outbox")).rows,
    );
    expect(events).toHaveLength(1);
    const envelope = eventEnvelopeSchema.parse(events[0]!.payload);
    expect(envelope.eventType).toBe("geospatial.layer.import.requested");
    expect(envelope.tenantId).toBe(alpha.tenantId);
  });

  it("rejects an oversized import", async () => {
    const layer = await createLayer(alphaToken, "parks");
    const response = await test.built.app.inject({
      method: "POST",
      url: `/layers/${layer.id}/imports`,
      headers: {
        ...auth(alphaToken),
        "content-type": "application/x-ndjson",
      },
      payload: "x".repeat(5000),
    });
    expect(response.statusCode).toBe(413);
  });

  it("enforces tenant isolation in the database itself", async () => {
    const layer = await createLayer(alphaToken, "parks");
    const noContext = await test.built.pool.query("SELECT id FROM layers");
    expect(noContext.rowCount).toBe(0);

    const job = await seedImportJob(test.built.pool, alpha, layer.id);
    await expect(
      withTenantTransaction(
        test.built.pool,
        { tenantId: beta.tenantId, actorId: beta.userId },
        async (client) => {
          await client.query(
            `INSERT INTO layer_features (tenant_id, layer_id, import_job_id, geometry)
             VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint(0, 0), 4326))`,
            [beta.tenantId, layer.id, job],
          );
        },
      ),
    ).rejects.toThrow();
  });
});
