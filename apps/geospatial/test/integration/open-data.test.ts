import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenantTransaction } from "@civitas/db";
import {
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  newTenantFixture,
  resetGeospatialTestDatabase,
  seedLayer,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

const DATASETS = "/open-data/datasets";

describe.skipIf(!integrationEnabled)("open-data staff datasets", () => {
  let test: GeospatialTestApp;
  let beta: TenantFixture;
  let writerToken: string;
  let betaToken: string;
  let viewerToken: string;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    test = await createGeospatialTestApp();
    beta = newTenantFixture();
    writerToken = await tokenFor(test.keys, test.alpha);
    betaToken = await tokenFor(test.keys, beta);
    viewerToken = await tokenFor(
      test.keys,
      test.alpha,
      ["layers:read"],
      "viewer",
    );
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  function body(layerId: string, overrides: Record<string, unknown> = {}) {
    return {
      slug: "road-network",
      title: "Road network",
      description: "Public road geometries",
      layerId,
      keywords: ["roads", "transport"],
      categories: ["transport", "reference"],
      publisher: "Municipal Mapping Office",
      contact: "open-data@example.pt",
      spatialCoverage: [-9.6, 41.0, -8.4, 41.3],
      temporalCoverage: {
        start: "2024-01-01T00:00:00.000Z",
        end: "2025-12-31T23:59:59.999Z",
      },
      licence: "CC-BY-4.0",
      updateFrequency: "weekly",
      formats: ["geojson"],
      format: "geojson",
      publicationDate: "2026-01-15T10:00:00.000Z",
      modificationDate: "2026-02-01T10:00:00.000Z",
      provenance: { source: "Municipal GIS", method: "Extract" },
      allowedProperties: ["name", "length_m"],
      ...overrides,
    };
  }

  async function createDataset(
    layerId: string,
    token = writerToken,
    overrides: Record<string, unknown> = {},
  ) {
    return test.built.app.inject({
      method: "POST",
      url: DATASETS,
      headers: auth(token),
      payload: body(layerId, overrides),
    });
  }

  async function createdDataset(
    layerId: string,
    token = writerToken,
    overrides: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const response = await createDataset(layerId, token, overrides);
    expect(response.statusCode).toBe(201);
    return response.json() as Record<string, unknown>;
  }

  async function transition(
    id: string,
    action: "publish" | "withdraw",
    expectedVersion: number,
    token = writerToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `${DATASETS}/${id}/${action}`,
      headers: auth(token),
      payload: { expectedVersion },
    });
  }

  it("creates a draft from an owned layer and lists it with pagination", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(layerId);
    expect(created).toMatchObject({
      slug: "road-network",
      title: "Road network",
      layerId,
      tenantId: test.alpha.tenantId,
      status: "draft",
      version: 1,
      publishedAt: null,
      withdrawnAt: null,
      keywords: ["roads", "transport"],
      categories: ["transport", "reference"],
      publisher: "Municipal Mapping Office",
      contact: "open-data@example.pt",
      spatialCoverage: [-9.6, 41.0, -8.4, 41.3],
      temporalCoverage: {
        start: "2024-01-01T00:00:00.000Z",
        end: "2025-12-31T23:59:59.999Z",
      },
      formats: ["geojson"],
      publicationDate: "2026-01-15T10:00:00.000Z",
      modificationDate: "2026-02-01T10:00:00.000Z",
      provenance: { source: "Municipal GIS", method: "Extract" },
      allowedProperties: ["name", "length_m"],
    });

    const detail = await test.built.app.inject({
      method: "GET",
      url: `${DATASETS}/${created.id}`,
      headers: auth(writerToken),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({ id: created.id, status: "draft" });

    const list = await test.built.app.inject({
      method: "GET",
      url: `${DATASETS}?limit=1&offset=0`,
      headers: auth(writerToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      items: [{ id: created.id }],
      pagination: { total: 1, limit: 1, offset: 0, hasMore: false },
    });
  });

  it("updates every metadata field with optimistic version checking", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(layerId);
    const id = created.id as string;
    const changes = {
      keywords: ["updated", "roads"],
      categories: ["reference"],
      publisher: "Updated Publisher",
      contact: "updated@example.pt",
      spatialCoverage: [-10, 40, -7, 42],
      temporalCoverage: {
        start: null,
        end: "2026-12-31T23:59:59.999Z",
      },
      publicationDate: "2026-03-01T10:00:00.000Z",
      modificationDate: "2026-03-02T10:00:00.000Z",
      provenance: "Updated lineage",
      formats: ["geojson"],
      format: "geojson",
    };
    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
      payload: { ...changes, expectedVersion: 1 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ ...changes, version: 2 });

    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
      payload: { publisher: "Stale Publisher", expectedVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("enforces layer ownership and allows the same slug in two tenants", async () => {
    const alphaLayer = await seedLayer(test.built.pool, test.alpha, "roads");
    const betaLayer = await seedLayer(test.built.pool, beta, "roads");
    const alpha = await createdDataset(alphaLayer);
    const betaDataset = await createdDataset(betaLayer, betaToken);
    expect(betaDataset.slug).toBe(alpha.slug);
    expect(betaDataset.tenantId).toBe(beta.tenantId);

    const duplicate = await createDataset(alphaLayer);
    expect(duplicate.statusCode).toBe(409);

    const foreignLayer = await createDataset(alphaLayer, betaToken, {
      slug: "foreign-layer",
    });
    expect(foreignLayer.statusCode).toBe(404);

    const betaList = await test.built.app.inject({
      method: "GET",
      url: DATASETS,
      headers: auth(betaToken),
    });
    expect((betaList.json() as { items: unknown[] }).items).toHaveLength(1);
    expect((betaList.json() as { items: Array<{ tenantId: string }> }).items[0]?.tenantId).toBe(
      beta.tenantId,
    );
  });

  it("validates property allowlists and other input before persisting", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    for (const allowedProperties of [
      [""],
      ["1name"],
      ["not-safe"],
      ["two words"],
      ["name;drop"],
      Array.from({ length: 101 }, (_, index) => `field_${index}`),
    ]) {
      const response = await createDataset(layerId, writerToken, {
        allowedProperties,
      });
      expect(response.statusCode).toBe(400);
    }
    const invalid = await createDataset(layerId, writerToken, {
      licence: "proprietary",
    });
    expect(invalid.statusCode).toBe(400);
    const invalidSlug = await createDataset(layerId, writerToken, {
      slug: "Not a slug",
    });
    expect(invalidSlug.statusCode).toBe(400);

    const invalidMetadata: Array<Record<string, unknown>> = [
      { keywords: [""] },
      { categories: [" "] },
      { publisher: "" },
      { contact: "" },
      { spatialCoverage: [2, 0, 1, 1] },
      {
        temporalCoverage: {
          start: "2026-02-01T00:00:00.000Z",
          end: "2026-01-01T00:00:00.000Z",
        },
      },
      { publicationDate: "not-a-date" },
      { modificationDate: "not-a-date" },
      { provenance: { source: { nested: true } } },
      { formats: [] },
      { formats: ["csv"] },
    ];
    for (const overrides of invalidMetadata) {
      const response = await createDataset(layerId, writerToken, overrides);
      expect(response.statusCode).toBe(400);
    }

    const list = await test.built.app.inject({
      method: "GET",
      url: DATASETS,
      headers: auth(writerToken),
    });
    expect((list.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("previews without publishing and supports explicit lifecycle transitions", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(layerId);
    const id = created.id as string;

    const preview = await test.built.app.inject({
      method: "GET",
      url: `${DATASETS}/${id}/preview`,
      headers: auth(writerToken),
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({
      id,
      status: "draft",
      tenantId: test.alpha.tenantId,
      publishedAt: null,
    });
    expect(preview.json()).not.toHaveProperty("properties");

    const published = await transition(id, "publish", 1);
    expect(published.statusCode).toBe(200);
    expect(published.json()).toMatchObject({
      status: "published",
      version: 2,
    });
    expect(published.json().publishedAt).toBeTruthy();

    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
      payload: { title: "Updated roads", expectedVersion: 2 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      title: "Updated roads",
      status: "published",
      version: 3,
      keywords: ["roads", "transport"],
      categories: ["transport", "reference"],
      publisher: "Municipal Mapping Office",
      contact: "open-data@example.pt",
      provenance: { source: "Municipal GIS", method: "Extract" },
    });

    const withdrawn = await transition(id, "withdraw", 3);
    expect(withdrawn.statusCode).toBe(200);
    expect(withdrawn.json()).toMatchObject({
      status: "withdrawn",
      version: 4,
    });
    expect(withdrawn.json().withdrawnAt).toBeTruthy();

    const republished = await transition(id, "publish", 4);
    expect(republished.statusCode).toBe(200);
    expect(republished.json()).toMatchObject({
      status: "published",
      version: 5,
      withdrawnAt: null,
    });
  });

  it("rejects stale versions and invalid transitions without changing state", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(layerId);
    const id = created.id as string;

    const immutableSlug = await test.built.app.inject({
      method: "PATCH",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
      payload: { slug: "renamed-road-network", expectedVersion: 1 },
    });
    expect(immutableSlug.statusCode).toBe(400);

    const staleUpdate = await test.built.app.inject({
      method: "PATCH",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
      payload: { title: "Stale", expectedVersion: 2 },
    });
    expect(staleUpdate.statusCode).toBe(409);
    const withdrawDraft = await transition(id, "withdraw", 1);
    expect(withdrawDraft.statusCode).toBe(409);

    await transition(id, "publish", 1);
    const publishAgain = await transition(id, "publish", 2);
    expect(publishAgain.statusCode).toBe(409);
    const staleWithdraw = await transition(id, "withdraw", 1);
    expect(staleWithdraw.statusCode).toBe(409);

    const detail = await test.built.app.inject({
      method: "GET",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
    });
    expect(detail.json()).toMatchObject({ status: "published", version: 2 });
  });

  it("allows viewers to read but denies every mutation and preview", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(layerId);
    const id = created.id as string;

    const list = await test.built.app.inject({
      method: "GET",
      url: DATASETS,
      headers: auth(viewerToken),
    });
    expect(list.statusCode).toBe(200);
    const detail = await test.built.app.inject({
      method: "GET",
      url: `${DATASETS}/${id}`,
      headers: auth(viewerToken),
    });
    expect(detail.statusCode).toBe(200);

    const requests = [
      {
        method: "POST" as const,
        url: DATASETS,
        payload: body(layerId, { slug: "viewer-draft" }),
      },
      {
        method: "PATCH" as const,
        url: `${DATASETS}/${id}`,
        payload: { title: "Viewer", expectedVersion: 1 },
      },
      { method: "GET" as const, url: `${DATASETS}/${id}/preview` },
      {
        method: "POST" as const,
        url: `${DATASETS}/${id}/publish`,
        payload: { expectedVersion: 1 },
      },
      {
        method: "POST" as const,
        url: `${DATASETS}/${id}/withdraw`,
        payload: { expectedVersion: 1 },
      },
    ];
    for (const request of requests) {
      const response = await test.built.app.inject({
        ...request,
        headers: auth(viewerToken),
      });
      expect(response.statusCode).toBe(403);
    }
  });

  it("fails closed for cross-tenant reads and mutations", async () => {
    const alphaLayer = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(alphaLayer);
    const id = created.id as string;

    for (const request of [
      { method: "GET" as const, url: `${DATASETS}/${id}` },
      {
        method: "PATCH" as const,
        url: `${DATASETS}/${id}`,
        payload: { title: "Cross tenant", expectedVersion: 1 },
      },
      {
        method: "POST" as const,
        url: `${DATASETS}/${id}/publish`,
        payload: { expectedVersion: 1 },
      },
      {
        method: "POST" as const,
        url: `${DATASETS}/${id}/withdraw`,
        payload: { expectedVersion: 1 },
      },
      { method: "GET" as const, url: `${DATASETS}/${id}/preview` },
    ]) {
      const response = await test.built.app.inject({
        ...request,
        headers: auth(betaToken),
      });
      expect(response.statusCode).toBe(404);
    }
  });

  it("enforces metadata and coverage constraints in PostgreSQL", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(layerId);
    const id = created.id as string;
    const invalidStatements = [
      "UPDATE open_data_datasets SET bbox_xmin = 2, bbox_xmax = 1 WHERE id = $1",
      `UPDATE open_data_datasets
       SET temporal_start = '2026-02-01T00:00:00.000Z',
           temporal_end = '2026-01-01T00:00:00.000Z'
       WHERE id = $1`,
      "UPDATE open_data_datasets SET formats = '[\"csv\"]'::jsonb WHERE id = $1",
      "UPDATE open_data_datasets SET provenance = '{\"source\":{\"nested\":true}}'::jsonb WHERE id = $1",
      "UPDATE open_data_datasets SET keywords = '[\"roads\",\"roads\"]'::jsonb WHERE id = $1",
      "UPDATE open_data_datasets SET publisher = '' WHERE id = $1",
      "UPDATE open_data_datasets SET publication_date = 'not-a-date' WHERE id = $1",
    ];
    for (const statement of invalidStatements) {
      await expect(
        withTenantTransaction(
          test.built.pool,
          { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
          async (client) => {
            await client.query(statement, [id]);
          },
        ),
      ).rejects.toThrow();
    }

    const detail = await test.built.app.inject({
      method: "GET",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      keywords: ["roads", "transport"],
      spatialCoverage: [-9.6, 41.0, -8.4, 41.3],
      temporalCoverage: {
        start: "2024-01-01T00:00:00.000Z",
        end: "2025-12-31T23:59:59.999Z",
      },
      formats: ["geojson"],
      provenance: { source: "Municipal GIS", method: "Extract" },
      publisher: "Municipal Mapping Office",
    });
  });

  it("enforces RLS without context and rejects cross-tenant relations", async () => {
    const alphaLayer = await seedLayer(test.built.pool, test.alpha, "roads");
    const betaLayer = await seedLayer(test.built.pool, beta, "roads");
    const alpha = await createdDataset(alphaLayer);
    await createdDataset(betaLayer, betaToken);

    const noContext = await test.built.pool.query(
      "SELECT id FROM open_data_datasets",
    );
    expect(noContext.rowCount).toBe(0);
    const noContextRelations = await test.built.pool.query(
      "SELECT dataset_id FROM open_data_dataset_layers",
    );
    expect(noContextRelations.rowCount).toBe(0);
    const noContextExports = await test.built.pool.query(
      "SELECT id FROM open_data_export_jobs",
    );
    expect(noContextExports.rowCount).toBe(0);

    const alphaRows = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{ tenant_id: string }>(
            "SELECT tenant_id FROM open_data_datasets",
          )
        ).rows,
    );
    expect(alphaRows).toEqual([{ tenant_id: test.alpha.tenantId }]);

    await expect(
      withTenantTransaction(
        test.built.pool,
        { tenantId: beta.tenantId, actorId: beta.userId },
        async (client) => {
          await client.query(
            `INSERT INTO open_data_dataset_layers
               (tenant_id, dataset_id, layer_id)
             VALUES ($1, $2, $3)`,
            [beta.tenantId, alpha.id, alphaLayer],
          );
        },
      ),
    ).rejects.toThrow();
  });

  it("rejects malformed ids, missing versions, and anonymous access", async () => {
    const layerId = await seedLayer(test.built.pool, test.alpha, "roads");
    const created = await createdDataset(layerId);
    const id = created.id as string;

    const malformed = await test.built.app.inject({
      method: "GET",
      url: `${DATASETS}/not-a-uuid`,
      headers: auth(writerToken),
    });
    expect(malformed.statusCode).toBe(400);
    const missingVersion = await test.built.app.inject({
      method: "PATCH",
      url: `${DATASETS}/${id}`,
      headers: auth(writerToken),
      payload: { title: "Missing version" },
    });
    expect(missingVersion.statusCode).toBe(400);
    const anonymous = await test.built.app.inject({
      method: "GET",
      url: DATASETS,
    });
    expect(anonymous.statusCode).toBe(401);
  });
});
