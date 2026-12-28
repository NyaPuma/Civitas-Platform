import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClient } from "redis";
import { createPool, withTenantTransaction } from "@civitas/db";
import { createServiceApp } from "@civitas/service-kit";
import { createTestKeys } from "@civitas/testing";
import { buildGeospatialApp } from "../../src/app.ts";
import { OpenDataPublicCache } from "../../src/open-data-cache.ts";
import {
  PublicCatalogueLimitError,
  listCappedPublicOpenDataDatasets,
} from "../../src/open-data-features.ts";
import { registerOpenDataPublicRoutes } from "../../src/routes/open-data-public.ts";
import {
  createGeospatialTestApp,
  databaseUrl,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  newTenantFixture,
  resetGeospatialTestDatabase,
  seedLayer,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

const STAFF = "/open-data/datasets";
const PUBLIC = "/public/open-data";

describe.skipIf(!integrationEnabled)("public open data catalogue", () => {
  let test: GeospatialTestApp;
  let beta: TenantFixture;
  let suspended: TenantFixture;
  let writerToken: string;
  let betaToken: string;
  let redis: ReturnType<typeof createClient>;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    beta = newTenantFixture();
    suspended = newTenantFixture();
    redis = createClient({
      url: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    });
    await redis.connect();
    test = await createGeospatialTestApp({
      resolveTenant: async (host) => {
        if (host === "alpha.test")
          return {
            tenantId: test.alpha.tenantId,
            status: "active",
            slug: "alpha",
            name: "Alpha",
          };
        if (host === "beta.test")
          return {
            tenantId: beta.tenantId,
            status: "active",
            slug: "beta",
            name: "Beta",
          };
        if (host === "suspended.test")
          return {
            tenantId: suspended.tenantId,
            status: "suspended",
            slug: "suspended",
            name: "Suspended",
          };
        return null;
      },
    });
    writerToken = await tokenFor(test.keys, test.alpha);
    betaToken = await tokenFor(test.keys, beta);
  });

  afterAll(async () => {
    await test?.built.app.close();
    if (redis?.isOpen) await redis.quit();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
    // Public cache and quota entries are tenant/version scoped; flush them so
    // tests never observe another test's entries.
    const keys = await redis.keys("odc:*");
    const quotaKeys = await redis.keys("rl:open-data-public*");
    const all = [...keys, ...quotaKeys];
    // node-redis v6: del takes an array; spreading deletes only the first key.
    if (all.length > 0) await redis.del(all);
  });

  const alphaHost = { host: "alpha.test" };
  const betaHost = { host: "beta.test" };

  async function seedImport(
    tenant: TenantFixture,
    layerId: string,
    status: "completed" | "running" | "failed" = "completed",
    completedAt?: string,
  ): Promise<string> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO import_jobs
             (tenant_id, layer_id, source_name, spool_path, checksum_sha256,
              bytes, created_by, status, completed_at)
           VALUES ($1, $2, 'fixture', '/dev/null', 'x', 0, $3, $4,
                   $5::timestamptz)
           RETURNING id`,
          [
            tenant.tenantId,
            layerId,
            tenant.userId,
            status,
            completedAt ?? null,
          ],
        );
        return result.rows[0]!.id;
      },
    );
  }

  async function seedFeature(
    tenant: TenantFixture,
    layerId: string,
    importJobId: string,
    coordinates: [number, number],
    properties: Record<string, unknown> = {},
    sourceFeatureId?: string,
  ): Promise<string> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO layer_features
             (tenant_id, layer_id, import_job_id, geometry, properties, source_feature_id)
           VALUES ($1, $2, $3,
                   ST_SetSRID(ST_MakePoint($4, $5), 4326), $6, $7)
           RETURNING id`,
          [
            tenant.tenantId,
            layerId,
            importJobId,
            coordinates[0],
            coordinates[1],
            properties,
            sourceFeatureId ?? null,
          ],
        );
        return result.rows[0]!.id;
      },
    );
  }

  function datasetBody(layerId: string, overrides: Record<string, unknown> = {}) {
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
    token: string,
    overrides: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const response = await test.built.app.inject({
      method: "POST",
      url: STAFF,
      headers: { authorization: `Bearer ${token}` },
      payload: datasetBody(layerId, overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as Record<string, unknown>;
  }

  async function publishDataset(
    id: string,
    expectedVersion: number,
    token = writerToken,
  ): Promise<void> {
    const response = await test.built.app.inject({
      method: "POST",
      url: `${STAFF}/${id}/publish`,
      headers: { authorization: `Bearer ${token}` },
      payload: { expectedVersion },
    });
    expect(response.statusCode).toBe(200);
  }

  async function withdrawDataset(
    id: string,
    expectedVersion: number,
    token = writerToken,
  ): Promise<void> {
    const response = await test.built.app.inject({
      method: "POST",
      url: `${STAFF}/${id}/withdraw`,
      headers: { authorization: `Bearer ${token}` },
      payload: { expectedVersion },
    });
    expect(response.statusCode).toBe(200);
  }

  /** Creates a layer + published dataset for the given tenant and returns both. */
  async function publishedDataset(
    tenant: TenantFixture,
    token: string,
    layerSlug: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{ layerId: string; dataset: Record<string, unknown> }> {
    const layerId = await seedLayer(test.built.pool, tenant, layerSlug);
    const dataset = await createDataset(layerId, token, overrides);
    await publishDataset(dataset.id as string, dataset.version as number, token);
    return { layerId, dataset };
  }

  describe("tenant resolution fails closed", () => {
    it("rejects unknown and suspended hosts on every public resource", async () => {
      const { dataset } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const importId = await seedImport(test.alpha, dataset.layerId as string);
      await seedFeature(
        test.alpha,
        dataset.layerId as string,
        importId,
        [-8.6, 41.1],
        { name: "Park" },
        "feature-1",
      );
      for (const host of ["unknown.test", "suspended.test"]) {
        for (const url of [
          `${PUBLIC}/datasets`,
          `${PUBLIC}/datasets/road-network`,
          `${PUBLIC}/ogc`,
          `${PUBLIC}/ogc/conformance`,
          `${PUBLIC}/ogc/collections`,
          `${PUBLIC}/ogc/collections/road-network`,
          `${PUBLIC}/ogc/collections/road-network/items`,
          `${PUBLIC}/ogc/collections/road-network/items/feature-1`,
          `${PUBLIC}/dcat`,
          `${PUBLIC}/dcat/datasets/road-network`,
        ]) {
          const response = await test.built.app.inject({
            method: "GET",
            url,
            headers: { host },
          });
          expect(response.statusCode, `${host} ${url}`).toBe(404);
        }
      }
    });

    it("never accepts a client-supplied tenant identity", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        title: "Alpha roads",
      });
      await publishedDataset(beta, betaToken, "roads", {
        title: "Beta roads",
      });
      // A forged tenant header or query parameter must not change the tenant.
      const withForgedHeader = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: { ...alphaHost, "x-tenant-id": beta.tenantId },
      });
      expect(withForgedHeader.statusCode).toBe(200);
      expect(withForgedHeader.json().title).toBe("Alpha roads");
      const withForgedQuery = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network?tenant_id=${beta.tenantId}&tenant=beta`,
        headers: alphaHost,
      });
      expect(withForgedQuery.statusCode).toBe(200);
      expect(withForgedQuery.json().title).toBe("Alpha roads");
    });

    it("honours X-Forwarded-Host only through the trusted proxy setting", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        title: "Alpha roads",
      });
      const response = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: { host: "proxy.internal", "x-forwarded-host": "alpha.test" },
      });
      // trustProxy is enabled for the test app, so the forwarded host wins.
      expect(response.statusCode).toBe(200);
      expect((response.json() as { items: unknown[] }).items).toHaveLength(1);
    });

    it("keeps links and cache keys consistent across proxy/direct and http/https", async () => {
      await publishedDataset(test.alpha, writerToken, "roads");
      const url = `${PUBLIC}/ogc/collections/road-network`;
      const linkHrefs = (body: unknown) =>
        (body as { links: Array<{ href: string }> }).links.map(
          (link) => link.href,
        );

      // Proxied https request: the raw Host is the internal proxy, the
      // resolved host/protocol are alpha.test/https.
      const proxied = await test.built.app.inject({
        method: "GET",
        url,
        headers: {
          host: "proxy.internal",
          "x-forwarded-host": "alpha.test",
          "x-forwarded-proto": "https",
        },
      });
      expect(proxied.statusCode).toBe(200);
      for (const href of linkHrefs(proxied.json())) {
        // Links are built from the resolved host/protocol, never the raw
        // proxy Host header.
        expect(href).toMatch(/^https:\/\/alpha\.test\//);
        expect(href).not.toContain("proxy.internal");
      }

      // A later direct http request must not receive the proxied cached body:
      // protocol is part of the cache key and of the links.
      const direct = await test.built.app.inject({
        method: "GET",
        url,
        headers: { host: "alpha.test" },
      });
      expect(direct.statusCode).toBe(200);
      const directSerialized = JSON.stringify(direct.json());
      expect(directSerialized).not.toContain("proxy.internal");
      expect(directSerialized).not.toContain("https://");
      for (const href of linkHrefs(direct.json())) {
        expect(href).toMatch(/^http:\/\/alpha\.test\//);
      }

      // The proxied https representation is still served with https links
      // from its own protocol-qualified cache entry.
      const proxiedAgain = await test.built.app.inject({
        method: "GET",
        url,
        headers: {
          host: "proxy.internal",
          "x-forwarded-host": "alpha.test",
          "x-forwarded-proto": "https",
        },
      });
      expect(proxiedAgain.statusCode).toBe(200);
      for (const href of linkHrefs(proxiedAgain.json())) {
        expect(href).toMatch(/^https:\/\/alpha\.test\//);
      }

      // Cache keys are protocol-qualified in Redis.
      const keys = await redis.keys("odc:*");
      expect(keys.some((key) => key.includes(":https:"))).toBe(true);
      expect(keys.some((key) => key.includes(":http:"))).toBe(true);
    });
  });

  describe("published-only dataset discovery", () => {
    it("lists and searches published datasets only", async () => {
      const draftLayer = await seedLayer(test.built.pool, test.alpha, "drafts");
      await createDataset(draftLayer, writerToken, { slug: "draft-dataset" });
      await publishedDataset(test.alpha, writerToken, "roads");

      const list = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: alphaHost,
      });
      expect(list.statusCode).toBe(200);
      const body = list.json() as {
        items: Array<Record<string, unknown>>;
        pagination: Record<string, unknown>;
      };
      expect(body.items).toHaveLength(1);
      expect(body.items[0]!.slug).toBe("road-network");
      expect(body.pagination).toMatchObject({ total: 1, limit: 50, offset: 0 });

      const detail = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/draft-dataset`,
        headers: alphaHost,
      });
      expect(detail.statusCode).toBe(404);
      const missing = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/no-such-dataset`,
        headers: alphaHost,
      });
      expect(missing.statusCode).toBe(404);
    });

    it("filters by full-text q, category and keyword with bounded pagination", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        slug: "road-network",
        title: "Road network",
        description: "Public road geometries",
        keywords: ["roads", "transport"],
        categories: ["transport"],
      });
      await publishedDataset(test.alpha, writerToken, "parks", {
        slug: "urban-parks",
        title: "Urban parks",
        description: "Green spaces",
        keywords: ["parks", "recreation"],
        categories: ["environment"],
      });
      await publishedDataset(test.alpha, writerToken, "buildings", {
        slug: "building-footprints",
        title: "Building footprints",
        description: "Built structures",
        keywords: ["buildings"],
        categories: ["reference"],
      });

      const get = (url: string) =>
        test.built.app.inject({ method: "GET", url, headers: alphaHost });

      const qMatch = await get(`${PUBLIC}/datasets?q=road`);
      expect(
        (qMatch.json() as { items: Array<{ slug: string }> }).items.map(
          (item) => item.slug,
        ),
      ).toEqual(["road-network"]);
      const qMiss = await get(`${PUBLIC}/datasets?q=nonexistent`);
      expect((qMiss.json() as { items: unknown[] }).items).toHaveLength(0);

      const category = await get(`${PUBLIC}/datasets?category=transport`);
      expect(
        (category.json() as { items: Array<{ slug: string }> }).items.map(
          (item) => item.slug,
        ),
      ).toEqual(["road-network"]);
      const keyword = await get(`${PUBLIC}/datasets?keyword=parks`);
      expect(
        (keyword.json() as { items: Array<{ slug: string }> }).items.map(
          (item) => item.slug,
        ),
      ).toEqual(["urban-parks"]);
      const noCategory = await get(`${PUBLIC}/datasets?category=unknown`);
      expect((noCategory.json() as { items: unknown[] }).items).toHaveLength(0);

      const page1 = await get(`${PUBLIC}/datasets?limit=2&offset=0`);
      expect((page1.json() as { items: unknown[] }).items).toHaveLength(2);
      expect(page1.json().pagination).toMatchObject({
        total: 3,
        limit: 2,
        offset: 0,
        hasMore: true,
      });
      const page2 = await get(`${PUBLIC}/datasets?limit=2&offset=2`);
      expect((page2.json() as { items: unknown[] }).items).toHaveLength(1);
      expect(page2.json().pagination.hasMore).toBe(false);

      for (const invalid of [
        `${PUBLIC}/datasets?limit=0`,
        `${PUBLIC}/datasets?limit=101`,
        `${PUBLIC}/datasets?offset=-1`,
      ]) {
        expect((await get(invalid)).statusCode).toBe(400);
      }

      const slugs = (response: { json: () => unknown }) =>
        (
          response.json() as {
            items: Array<{ slug: string }>;
          }
        ).items.map((item) => item.slug);

      // Actual PostgreSQL full-text semantics: lexeme matching over title,
      // description, slug, publisher, keywords and categories.
      expect(slugs(await get(`${PUBLIC}/datasets?q=recreation`))).toEqual([
        "urban-parks",
      ]);
      expect(slugs(await get(`${PUBLIC}/datasets?q=geometries`))).toEqual([
        "road-network",
      ]);
      expect(
        slugs(
          await get(
            `${PUBLIC}/datasets?q=${encodeURIComponent('"urban parks"')}`,
          ),
        ),
      ).toEqual(["urban-parks"]);

      // Substring-only matches are not full-text matches: "roadnetwork" is a
      // single lexeme and must not match the query lexeme "road".
      await publishedDataset(test.alpha, writerToken, "atlas", {
        slug: "roadnetwork-atlas",
        title: "Roadnetwork atlas",
        description: "Scans",
      });
      expect(slugs(await get(`${PUBLIC}/datasets?q=road`))).toEqual([
        "road-network",
      ]);
      expect(slugs(await get(`${PUBLIC}/datasets?q=roadnetwork`))).toEqual([
        "roadnetwork-atlas",
      ]);

      // Hostile input is handled safely by websearch_to_tsquery and never
      // produces a server error.
      for (const hostile of [
        "road OR 1=1",
        "'; DROP TABLE open_data_datasets;--",
        "(unbalanced",
      ]) {
        const response = await get(
          `${PUBLIC}/datasets?q=${encodeURIComponent(hostile)}`,
        );
        expect(response.statusCode, hostile).toBe(200);
        expect(
          Array.isArray((response.json() as { items: unknown[] }).items),
        ).toBe(true);
      }
    });

    it("isolates tenants with overlapping dataset slugs", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        title: "Alpha roads",
      });
      await publishedDataset(beta, betaToken, "roads", {
        title: "Beta roads",
      });
      const alphaList = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: alphaHost,
      });
      expect(
        (alphaList.json() as { items: Array<{ title: string }> }).items.map(
          (item) => item.title,
        ),
      ).toEqual(["Alpha roads"]);
      const betaList = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: betaHost,
      });
      expect(
        (betaList.json() as { items: Array<{ title: string }> }).items.map(
          (item) => item.title,
        ),
      ).toEqual(["Beta roads"]);
      const alphaDetail = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: alphaHost,
      });
      expect(alphaDetail.json().title).toBe("Alpha roads");
      const betaDetail = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: betaHost,
      });
      expect(betaDetail.json().title).toBe("Beta roads");
    });

    it("never exposes staff-only metadata fields publicly", async () => {
      await publishedDataset(test.alpha, writerToken, "roads");
      for (const url of [
        `${PUBLIC}/datasets`,
        `${PUBLIC}/datasets/road-network`,
        `${PUBLIC}/ogc/collections`,
        `${PUBLIC}/ogc/collections/road-network`,
        `${PUBLIC}/dcat`,
        `${PUBLIC}/dcat/datasets/road-network`,
      ]) {
        const response = await test.built.app.inject({
          method: "GET",
          url,
          headers: alphaHost,
        });
        expect(response.statusCode).toBe(200);
        const serialized = JSON.stringify(response.json());
        for (const forbidden of [
          "open-data@example.pt",
          "Municipal GIS",
          "contact",
          "provenance",
          "tenantId",
          "tenant_id",
          "layerId",
          "layer_id",
          "allowedProperties",
          "allowed_properties",
          test.alpha.tenantId,
        ]) {
          expect(serialized, `${url} must not contain ${forbidden}`).not.toContain(
            forbidden,
          );
        }
      }
    });
  });

  describe("OGC API - Features Core-shaped resources", () => {
    async function seedRoads() {
      const { layerId, dataset } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const firstImport = await seedImport(test.alpha, layerId, "completed", "2026-01-01T00:00:00.000Z");
      await seedFeature(test.alpha, layerId, firstImport, [-8.6, 41.1], {
        name: "Riverside park",
        length_m: 12.5,
        internal_code: "SECRET",
      }, "feature-1");
      await seedFeature(test.alpha, layerId, firstImport, [-8.7, 41.2], {
        name: "No source id",
        secret: "hidden",
      });
      return { layerId, dataset, firstImport };
    }

    it("serves landing, conformance and collections documents", async () => {
      await seedRoads();
      const landing = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc`,
        headers: alphaHost,
      });
      expect(landing.statusCode).toBe(200);
      expect(landing.headers["content-type"]).toContain("application/json");
      const rels = (landing.json() as { links: Array<{ rel: string }> }).links.map(
        (link) => link.rel,
      );
      expect(rels).toEqual(
        expect.arrayContaining(["self", "conformance", "data", "service-doc"]),
      );
      // No OpenAPI service-desc link and no OpenAPI conformance class.
      expect(rels).not.toContain("service-desc");

      const apiDefinition = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/api`,
        headers: alphaHost,
      });
      expect(apiDefinition.statusCode).toBe(200);
      expect(apiDefinition.headers["content-type"]).toContain(
        "application/json",
      );
      const definition = apiDefinition.json() as {
        baseUrl: string;
        resources: Array<{ path: string; parameters?: string[] }>;
      };
      expect(definition.baseUrl).toBe(
        "http://alpha.test/public/open-data/ogc",
      );
      const items = definition.resources.find((resource) =>
        resource.path.includes("items"),
      );
      expect(items?.parameters).toEqual(
        expect.arrayContaining(["bbox", "datetime", "limit", "offset"]),
      );

      const conformance = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/conformance`,
        headers: alphaHost,
      });
      expect(conformance.statusCode).toBe(200);
      expect(conformance.json()).toEqual({
        conformsTo: [
          "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core",
          "https://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections",
        ],
      });

      const collections = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections`,
        headers: alphaHost,
      });
      expect(collections.statusCode).toBe(200);
      const collectionList = collections.json() as {
        collections: Array<Record<string, unknown>>;
      };
      expect(collectionList.collections).toHaveLength(1);
      expect(collectionList.collections[0]!.id).toBe("road-network");

      const collection = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections/road-network`,
        headers: alphaHost,
      });
      expect(collection.statusCode).toBe(200);
      expect(collection.json()).toMatchObject({
        id: "road-network",
        title: "Road network",
        extent: {
          spatial: {
            bbox: [[-9.6, 41.0, -8.4, 41.3]],
            crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
          },
        },
      });

      for (const url of [
        `${PUBLIC}/ogc/collections/unknown`,
        `${PUBLIC}/ogc/collections/unknown/items`,
      ]) {
        const response = await test.built.app.inject({
          method: "GET",
          url,
          headers: alphaHost,
        });
        expect(response.statusCode).toBe(404);
      }
    });

    it("serves the complete collections list without invented pagination semantics", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        slug: "road-network",
      });
      await publishedDataset(test.alpha, writerToken, "parks", {
        slug: "urban-parks",
      });
      // OGC API - Common Part 2 defines no pagination for the collections
      // response, so limit/offset are not honoured: the complete list is
      // returned instead of an invented paginated page.
      const response = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections?limit=1`,
        headers: alphaHost,
      });
      expect(response.statusCode).toBe(200);
      const body = response.json() as {
        collections: unknown[];
        links: Array<{ rel: string }>;
      };
      expect(body.collections).toHaveLength(2);
      const rels = body.links.map((link) => link.rel);
      expect(rels).not.toContain("next");
      expect(rels).not.toContain("prev");
    });

    it("returns GeoJSON items from the latest completed import only", async () => {
      const { layerId } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const oldImport = await seedImport(
        test.alpha,
        layerId,
        "completed",
        "2026-01-01T00:00:00.000Z",
      );
      await seedFeature(test.alpha, layerId, oldImport, [-8.6, 41.1], {
        name: "Old feature",
      }, "old-feature");
      const latestImport = await seedImport(
        test.alpha,
        layerId,
        "completed",
        "2026-02-01T00:00:00.000Z",
      );
      await seedFeature(test.alpha, layerId, latestImport, [-8.6, 41.1], {
        name: "Current feature",
        length_m: 5,
        internal_code: "SECRET",
      }, "current-feature");
      await seedFeature(test.alpha, layerId, latestImport, [-8.7, 41.2], {
        name: "No source id",
      });
      // A newer but incomplete import must not hide the latest completed one.
      const runningImport = await seedImport(test.alpha, layerId, "running");
      await seedFeature(test.alpha, layerId, runningImport, [-8.8, 41.3], {
        name: "Running feature",
      }, "running-feature");

      const items = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections/road-network/items`,
        headers: alphaHost,
      });
      expect(items.statusCode).toBe(200);
      expect(items.headers["content-type"]).toContain("application/geo+json");
      const collection = items.json() as {
        type: string;
        features: Array<{
          id: string;
          properties: Record<string, unknown>;
          geometry: { coordinates: [number, number] };
        }>;
        numberReturned: number;
        links: Array<{ rel: string; href: string }>;
      };
      expect(collection.type).toBe("FeatureCollection");
      // numberMatched is omitted: the unbounded COUNT(*) query is removed.
      expect(collection).not.toHaveProperty("numberMatched");
      expect(collection.numberReturned).toBe(2);
      const ids = collection.features.map((feature) => feature.id);
      // Historical and running imports never leak; source ids are preferred,
      // row UUIDs are the fallback when no source id exists.
      expect(ids).toContain("current-feature");
      const fallbackIds = ids.filter((id) => id !== "current-feature");
      expect(fallbackIds).toHaveLength(1);
      expect(fallbackIds[0]).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
      expect(ids).not.toContain("old-feature");
      expect(ids).not.toContain("running-feature");
      for (const feature of collection.features) {
        expect(Object.keys(feature.properties).sort()).toEqual(
          Object.keys(
            feature.id === "current-feature"
              ? { name: true, length_m: true }
              : { name: true },
          ).sort(),
        );
        expect(feature.properties).not.toHaveProperty("internal_code");
        expect(feature.properties).not.toHaveProperty("secret");
        // WGS84 longitude/latitude order.
        expect(feature.geometry.coordinates[0]).toBeGreaterThanOrEqual(-180);
        expect(feature.geometry.coordinates[1]).toBeGreaterThanOrEqual(-90);
      }
      expect(collection.links.map((link) => link.rel)).toContain("self");
    });

    it("uses response generation time for timeStamp while validators track the data version", async () => {
      const { layerId, dataset } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const importId = await seedImport(
        test.alpha,
        layerId,
        "completed",
        "2026-01-01T00:00:00.000Z",
      );
      await seedFeature(test.alpha, layerId, importId, [-8.6, 41.1], {
        name: "A",
      }, "f1");
      // Force the data-version timestamps into the past so response time is
      // clearly distinguishable from the data version.
      await withTenantTransaction(
        test.built.pool,
        { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
        async (client) => {
          await client.query(
            "UPDATE layers SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = $1",
            [layerId],
          );
          await client.query(
            "UPDATE open_data_datasets SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = $1",
            [dataset.id],
          );
        },
      );

      const url = `${PUBLIC}/ogc/collections/road-network/items`;
      const first = await test.built.app.inject({
        method: "GET",
        url,
        headers: alphaHost,
      });
      expect(first.statusCode).toBe(200);
      const firstBody = first.json() as { timeStamp: string };
      const firstTime = Date.parse(firstBody.timeStamp);
      // timeStamp is the response generation time, not the data version time.
      expect(firstTime).toBeGreaterThan(Date.parse("2026-01-02T00:00:00.000Z"));
      expect(Math.abs(Date.now() - firstTime)).toBeLessThan(30_000);
      // Last-Modified and the ETag still track the data version.
      const lastModified = first.headers["last-modified"] as string;
      expect(lastModified).toBeTruthy();
      expect(Date.parse(lastModified)).toBeLessThan(
        Date.parse("2026-01-02T00:00:00.000Z"),
      );
      const etag = first.headers.etag as string;

      // A second request (possibly served from the Redis cache) carries a
      // fresh response timeStamp but the same version-bound ETag.
      await new Promise((resolve) => setTimeout(resolve, 25));
      const second = await test.built.app.inject({
        method: "GET",
        url,
        headers: alphaHost,
      });
      expect(second.statusCode).toBe(200);
      const secondBody = second.json() as { timeStamp: string };
      expect(Date.parse(secondBody.timeStamp)).toBeGreaterThan(firstTime);
      expect(second.headers.etag).toBe(etag);

      // Conditional revalidation still works against the data version.
      const notModified = await test.built.app.inject({
        method: "GET",
        url,
        headers: { ...alphaHost, "if-none-match": etag },
      });
      expect(notModified.statusCode).toBe(304);
    });

    it("validates bbox and pagination and paginates with next/prev links", async () => {
      const { layerId } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const importId = await seedImport(test.alpha, layerId);
      await seedFeature(test.alpha, layerId, importId, [-8.6, 41.1], { name: "A" }, "f1");
      await seedFeature(test.alpha, layerId, importId, [-8.7, 41.2], { name: "B" }, "f2");
      await seedFeature(test.alpha, layerId, importId, [-8.8, 41.3], { name: "C" }, "f3");

      const get = (url: string) =>
        test.built.app.inject({ method: "GET", url, headers: alphaHost });

      const page1 = await get(
        `${PUBLIC}/ogc/collections/road-network/items?limit=2&offset=0`,
      );
      expect(page1.statusCode).toBe(200);
      const page1Body = page1.json() as {
        features: unknown[];
        numberReturned: number;
        links: Array<{ rel: string; href: string }>;
      };
      expect(page1Body.features).toHaveLength(2);
      expect(page1Body).not.toHaveProperty("numberMatched");
      expect(page1Body.numberReturned).toBe(2);
      expect(page1Body.links.map((link) => link.rel)).toContain("next");
      expect(page1Body.links.map((link) => link.rel)).not.toContain("prev");

      const page2 = await get(
        `${PUBLIC}/ogc/collections/road-network/items?limit=2&offset=2`,
      );
      const page2Body = page2.json() as {
        features: unknown[];
        links: Array<{ rel: string; href: string }>;
      };
      expect(page2Body.features).toHaveLength(1);
      expect(page2Body.links.map((link) => link.rel)).toContain("prev");
      expect(page2Body.links.map((link) => link.rel)).not.toContain("next");

      const bboxHit = await get(
        `${PUBLIC}/ogc/collections/road-network/items?bbox=-8.65,41.05,-8.55,41.15`,
      );
      expect((bboxHit.json() as { features: unknown[] }).features).toHaveLength(1);
      const bboxMiss = await get(
        `${PUBLIC}/ogc/collections/road-network/items?bbox=0,0,1,1`,
      );
      expect((bboxMiss.json() as { features: unknown[] }).features).toHaveLength(0);
      expect((bboxMiss.json() as { numberReturned: number }).numberReturned).toBe(0);

      for (const invalid of [
        `${PUBLIC}/ogc/collections/road-network/items?bbox=not-a-bbox`,
        `${PUBLIC}/ogc/collections/road-network/items?bbox=2,0,1,1`,
        `${PUBLIC}/ogc/collections/road-network/items?limit=0`,
        `${PUBLIC}/ogc/collections/road-network/items?limit=101`,
        `${PUBLIC}/ogc/collections/road-network/items?offset=-1`,
      ]) {
        expect((await get(invalid)).statusCode, invalid).toBe(400);
      }
    });

    it("validates datetime and applies the Core match-all rule without temporal geometry", async () => {
      const { layerId } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const importId = await seedImport(test.alpha, layerId);
      await seedFeature(test.alpha, layerId, importId, [-8.6, 41.1], { name: "A" }, "f1");
      await seedFeature(test.alpha, layerId, importId, [-8.7, 41.2], { name: "B" }, "f2");

      const get = (query: string) =>
        test.built.app.inject({
          method: "GET",
          url: `${PUBLIC}/ogc/collections/road-network/items?${query}`,
          headers: alphaHost,
        });

      // layer_features has no temporal geometry, so every feature matches all
      // valid datetime expressions (Core match-all rule); imported_at is
      // deliberately not used as temporal geometry.
      for (const datetime of [
        "2024-06-01",
        "2024-06-01T10:00:00Z",
        "2024-01-01/2024-12-31",
        "2024-01-01/",
        "/2024-12-31",
      ]) {
        const response = await get(
          `datetime=${encodeURIComponent(datetime)}`,
        );
        expect(response.statusCode, datetime).toBe(200);
        const body = response.json() as {
          features: unknown[];
          links: Array<{ rel: string; href: string }>;
        };
        expect(body.features).toHaveLength(2);
        // The datetime parameter is preserved in pagination/navigation links.
        const self = body.links.find((link) => link.rel === "self");
        expect(self?.href).toContain("datetime=");
      }

      for (const invalid of [
        "not-a-date",
        "2024-13-01",
        "2024-02-30",
        "2024-01-01/2023-01-01",
        "/",
        "2024-01-01/2024-02-01/2024-03-01",
      ]) {
        const response = await get(
          `datetime=${encodeURIComponent(invalid)}`,
        );
        expect(response.statusCode, invalid).toBe(400);
      }
    });

    it("serves individual features by source id or row UUID", async () => {
      const { layerId } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const importId = await seedImport(test.alpha, layerId);
      await seedFeature(test.alpha, layerId, importId, [-8.6, 41.1], {
        name: "With source",
        internal: true,
      }, "feature-1");
      const rowId = await seedFeature(test.alpha, layerId, importId, [-8.7, 41.2], {
        name: "Without source",
      });

      const bySourceId = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections/road-network/items/feature-1`,
        headers: alphaHost,
      });
      expect(bySourceId.statusCode).toBe(200);
      expect(bySourceId.headers["content-type"]).toContain("application/geo+json");
      expect(bySourceId.json()).toMatchObject({
        type: "Feature",
        id: "feature-1",
        properties: { name: "With source" },
      });
      expect(bySourceId.json().properties).not.toHaveProperty("internal");

      const byRowId = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections/road-network/items/${rowId}`,
        headers: alphaHost,
      });
      expect(byRowId.statusCode).toBe(200);
      expect(byRowId.json()).toMatchObject({
        type: "Feature",
        id: rowId,
        properties: { name: "Without source" },
      });

      const missing = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections/road-network/items/no-such-feature`,
        headers: alphaHost,
      });
      expect(missing.statusCode).toBe(404);
    });

    it("returns 404 across tenants for collections and features", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        slug: "alpha-only",
      });
      const layerId = await seedLayer(test.built.pool, beta, "beta-roads");
      const betaDataset = await createDataset(layerId, betaToken, {
        slug: "beta-only",
      });
      await publishDataset(betaDataset.id as string, betaDataset.version as number, betaToken);
      const importId = await seedImport(beta, layerId);
      await seedFeature(beta, layerId, importId, [-8.6, 41.1], { name: "Beta" }, "beta-feature");

      for (const url of [
        `${PUBLIC}/datasets/alpha-only`,
        `${PUBLIC}/ogc/collections/alpha-only`,
        `${PUBLIC}/ogc/collections/alpha-only/items`,
        `${PUBLIC}/dcat/datasets/alpha-only`,
      ]) {
        const response = await test.built.app.inject({
          method: "GET",
          url,
          headers: betaHost,
        });
        expect(response.statusCode, url).toBe(404);
      }
      const betaFeature = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections/beta-only/items/beta-feature`,
        headers: alphaHost,
      });
      expect(betaFeature.statusCode).toBe(404);
    });
  });

  describe("withdrawal and cache behaviour", () => {
    it("removes withdrawn datasets from every public surface", async () => {
      const { dataset } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const id = dataset.id as string;
      const version = dataset.version as number;
      const layerId = dataset.layerId as string;
      const importId = await seedImport(test.alpha, layerId);
      await seedFeature(test.alpha, layerId, importId, [-8.6, 41.1], { name: "A" }, "f1");

      const before = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: alphaHost,
      });
      expect(before.statusCode).toBe(200);

      await withdrawDataset(id, version + 1);

      const list = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: alphaHost,
      });
      expect((list.json() as { items: unknown[] }).items).toHaveLength(0);
      for (const url of [
        `${PUBLIC}/datasets/road-network`,
        `${PUBLIC}/ogc/collections/road-network`,
        `${PUBLIC}/ogc/collections/road-network/items`,
        `${PUBLIC}/ogc/collections/road-network/items/f1`,
        `${PUBLIC}/dcat/datasets/road-network`,
      ]) {
        const response = await test.built.app.inject({
          method: "GET",
          url,
          headers: alphaHost,
        });
        expect(response.statusCode, url).toBe(404);
      }
      const catalog = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat`,
        headers: alphaHost,
      });
      expect(
        (catalog.json() as { "dcat:dataset": unknown[] })["dcat:dataset"],
      ).toHaveLength(0);
    });

    it("issues ETags, Last-Modified and conditional 304 responses", async () => {
      await publishedDataset(test.alpha, writerToken, "roads");
      const first = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: alphaHost,
      });
      expect(first.statusCode).toBe(200);
      const etag = first.headers.etag as string;
      expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
      expect(first.headers["last-modified"]).toBeTruthy();
      expect(first.headers["cache-control"]).toContain("public");
      expect(first.headers.vary).toContain("Host");

      const notModified = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: { ...alphaHost, "if-none-match": etag },
      });
      expect(notModified.statusCode).toBe(304);
      expect(notModified.body).toBe("");

      const byDate = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: {
          ...alphaHost,
          "if-modified-since": first.headers["last-modified"] as string,
        },
      });
      expect(byDate.statusCode).toBe(304);

      const stale = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: { ...alphaHost, "if-none-match": '"stale"' },
      });
      expect(stale.statusCode).toBe(200);
    });

    it("changes ETags and bodies after metadata updates", async () => {
      const { dataset } = await publishedDataset(
        test.alpha,
        writerToken,
        "roads",
      );
      const first = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: alphaHost,
      });
      const updated = await test.built.app.inject({
        method: "PATCH",
        url: `${STAFF}/${dataset.id}`,
        headers: { authorization: `Bearer ${writerToken}` },
        // Publishing bumped the version from 1 to 2.
        payload: { title: "Updated roads", expectedVersion: (dataset.version as number) + 1 },
      });
      expect(updated.statusCode).toBe(200);
      const second = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: alphaHost,
      });
      expect(second.statusCode).toBe(200);
      expect(second.json().title).toBe("Updated roads");
      expect(second.headers.etag).not.toBe(first.headers.etag);
      const revalidated = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: { ...alphaHost, "if-none-match": first.headers.etag as string },
      });
      expect(revalidated.statusCode).toBe(200);
    });

    it("keeps cache entries tenant- and host-qualified in Redis", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        title: "Alpha roads",
      });
      await publishedDataset(beta, betaToken, "roads", { title: "Beta roads" });
      const alphaResponse = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: alphaHost,
      });
      expect(alphaResponse.json().title).toBe("Alpha roads");
      const betaResponse = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets/road-network`,
        headers: betaHost,
      });
      expect(betaResponse.json().title).toBe("Beta roads");

      const keys = await redis.keys("odc:*");
      expect(keys.length).toBeGreaterThan(0);
      const alphaKeys = keys.filter((key) => key.includes(test.alpha.tenantId));
      const betaKeys = keys.filter((key) => key.includes(beta.tenantId));
      expect(alphaKeys.length).toBeGreaterThan(0);
      expect(betaKeys.length).toBeGreaterThan(0);
      // No key may be shared across tenants.
      for (const key of alphaKeys) expect(key).not.toContain(beta.tenantId);
      for (const key of betaKeys) expect(key).not.toContain(test.alpha.tenantId);
    });
  });

  describe("configured catalogue hard cap", () => {
    let capped: GeospatialTestApp;
    let cappedToken: string;

    beforeAll(async () => {
      capped = await createGeospatialTestApp({
        config: { publicCatalogueMaxDatasets: 2 },
      });
      cappedToken = await tokenFor(capped.keys, capped.alpha);
    });

    afterAll(async () => {
      await capped?.built.app.close();
    });

    async function createPublished(slug: string): Promise<void> {
      const layerId = await seedLayer(
        capped.built.pool,
        capped.alpha,
        `${slug}-layer`,
      );
      const created = await capped.built.app.inject({
        method: "POST",
        url: STAFF,
        headers: { authorization: `Bearer ${cappedToken}` },
        payload: datasetBody(layerId, { slug }),
      });
      expect(created.statusCode).toBe(201);
      const dataset = created.json() as { id: string; version: number };
      const published = await capped.built.app.inject({
        method: "POST",
        url: `${STAFF}/${dataset.id}/publish`,
        headers: { authorization: `Bearer ${cappedToken}` },
        payload: { expectedVersion: dataset.version },
      });
      expect(published.statusCode).toBe(200);
    }

    it("returns a documented bounded error when the tenant exceeds the cap", async () => {
      await createPublished("roads");
      await createPublished("parks");
      await createPublished("buildings"); // 3 published > cap of 2
      for (const url of [`${PUBLIC}/dcat`, `${PUBLIC}/ogc/collections`]) {
        const response = await capped.built.app.inject({
          method: "GET",
          url,
          headers: alphaHost,
        });
        expect(response.statusCode, url).toBe(409);
        const body = response.json() as {
          error: { code: string; details?: { limit?: number } };
        };
        expect(body.error.code).toBe("catalogue_limit_exceeded");
        expect(body.error.details?.limit).toBe(2);
      }
    });

    it("serves the complete representation at exactly the cap without truncation", async () => {
      await createPublished("roads");
      await createPublished("parks");
      const catalog = await capped.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat`,
        headers: alphaHost,
      });
      expect(catalog.statusCode).toBe(200);
      expect(
        (catalog.json() as { "dcat:dataset": unknown[] })["dcat:dataset"],
      ).toHaveLength(2);
      const collections = await capped.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections`,
        headers: alphaHost,
      });
      expect(collections.statusCode).toBe(200);
      expect(
        (collections.json() as { collections: unknown[] }).collections,
      ).toHaveLength(2);
    });

    it("recovers once the tenant drops below the cap (errors are not cached)", async () => {
      await createPublished("roads");
      await createPublished("parks");
      await createPublished("buildings");
      const overCap = await capped.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat`,
        headers: alphaHost,
      });
      expect(overCap.statusCode).toBe(409);
      const staffList = await capped.built.app.inject({
        method: "GET",
        url: STAFF,
        headers: { authorization: `Bearer ${cappedToken}` },
      });
      const datasets = (
        staffList.json() as {
          items: Array<{ id: string; slug: string; version: number }>;
        }
      ).items;
      const target = datasets.find((dataset) => dataset.slug === "buildings");
      expect(target).toBeDefined();
      const withdrawn = await capped.built.app.inject({
        method: "POST",
        url: `${STAFF}/${target!.id}/withdraw`,
        headers: { authorization: `Bearer ${cappedToken}` },
        payload: { expectedVersion: target!.version },
      });
      expect(withdrawn.statusCode).toBe(200);
      const recovered = await capped.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat`,
        headers: alphaHost,
      });
      expect(recovered.statusCode).toBe(200);
      expect(
        (recovered.json() as { "dcat:dataset": unknown[] })["dcat:dataset"],
      ).toHaveLength(2);
    });

    it("keeps the JSON dataset listing and OGC items bounded with limit/offset", async () => {
      await createPublished("roads");
      await createPublished("parks");
      await createPublished("buildings");
      const list = await capped.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets?limit=2&offset=0`,
        headers: alphaHost,
      });
      expect(list.statusCode).toBe(200);
      const listBody = list.json() as {
        items: unknown[];
        pagination: { total: number; limit: number };
      };
      expect(listBody.items).toHaveLength(2);
      expect(listBody.pagination).toMatchObject({ total: 3, limit: 2 });
      const items = await capped.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/ogc/collections/roads/items?limit=1&offset=0`,
        headers: alphaHost,
      });
      expect(items.statusCode).toBe(200);
    });

    it("bounds the catalogue query at cap + 1 rows and never truncates", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        slug: "roads",
      });
      await publishedDataset(test.alpha, writerToken, "parks", {
        slug: "parks",
      });
      await publishedDataset(test.alpha, writerToken, "buildings", {
        slug: "buildings",
      });
      await expect(
        listCappedPublicOpenDataDatasets(
          test.built.pool,
          test.alpha.tenantId,
          2,
        ),
      ).rejects.toThrow(PublicCatalogueLimitError);
      const atCap = await listCappedPublicOpenDataDatasets(
        test.built.pool,
        test.alpha.tenantId,
        3,
      );
      expect(atCap).toHaveLength(3);
      expect(atCap.map((dataset) => dataset.slug).sort()).toEqual([
        "buildings",
        "parks",
        "roads",
      ]);
    });
  });

  describe("DCAT-AP 3.0.1 exports", () => {
    it("serves the complete catalog without invented pagination semantics", async () => {
      await publishedDataset(test.alpha, writerToken, "roads", {
        slug: "road-network",
      });
      await publishedDataset(test.alpha, writerToken, "parks", {
        slug: "urban-parks",
      });
      // DCAT-AP 3.0.1 defines no pagination for Catalog resources, so
      // limit/offset are not honoured and no Link pagination headers exist.
      const catalog = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat?limit=1`,
        headers: alphaHost,
      });
      expect(catalog.statusCode).toBe(200);
      const body = catalog.json() as { "dcat:dataset": unknown[] };
      expect(body["dcat:dataset"]).toHaveLength(2);
      expect(catalog.headers.link).toBeUndefined();
    });

    it("serves a JSON-LD catalog and dataset descriptions", async () => {
      await publishedDataset(test.alpha, writerToken, "roads");
      const catalog = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat`,
        headers: alphaHost,
      });
      expect(catalog.statusCode).toBe(200);
      expect(catalog.headers["content-type"]).toContain("application/ld+json");
      const catalogBody = catalog.json() as Record<string, unknown>;
      expect(catalogBody["@context"]).toContain("DCAT-AP/releases/3.0.1");
      expect(catalogBody["@type"]).toBe("dcat:Catalog");
      const datasets = catalogBody["dcat:dataset"] as Array<
        Record<string, unknown>
      >;
      expect(datasets).toHaveLength(1);
      expect(datasets[0]!["@type"]).toBe("dcat:Dataset");
      expect(datasets[0]!["dct:title"]).toBe("Road network");

      const dataset = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat/datasets/road-network`,
        headers: alphaHost,
      });
      expect(dataset.statusCode).toBe(200);
      expect(dataset.headers["content-type"]).toContain("application/ld+json");
      const datasetBody = dataset.json() as Record<string, unknown>;
      // The standalone dataset node is processable JSON-LD on its own.
      expect(datasetBody["@context"]).toContain("DCAT-AP/releases/3.0.1");
      expect(datasetBody["@type"]).toBe("dcat:Dataset");
      expect(datasetBody["dct:license"]).toBe(
        "https://creativecommons.org/licenses/by/4.0/",
      );
      const distributions = datasetBody["dcat:distribution"] as Array<
        Record<string, unknown>
      >;
      expect(distributions[0]!["dcat:accessURL"]).toEqual({
        "@id":
          "http://alpha.test/public/open-data/ogc/collections/road-network/items",
      });
      expect(distributions[0]).not.toHaveProperty("dcat:endpointURL");
      expect(distributions[0]).not.toHaveProperty("dcat:endpointDescription");
      // dcat:theme requires skos:Concept values; plain category literals are
      // not emitted as themes.
      expect(datasetBody).not.toHaveProperty("dcat:theme");
      expect(datasetBody["dct:spatial"]).toEqual({
        "@type": "dct:Location",
        "dcat:bbox": "-9.6 41 -8.4 41.3",
      });
      // Task 6 owns export execution: no download links may be published.
      expect(JSON.stringify(datasetBody)).not.toContain("downloadURL");

      const missing = await test.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/dcat/datasets/unknown`,
        headers: alphaHost,
      });
      expect(missing.statusCode).toBe(404);
    });
  });

});

describe.skipIf(!integrationEnabled)("public open data rate limiting", () => {
  let limited: GeospatialTestApp;
  let alpha: TenantFixture;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    alpha = newTenantFixture();
    limited = await createGeospatialTestApp({
      config: {
        publicRateLimitPerMinute: 1,
        publicClientRateLimitPerMinute: 6000,
      },
      resolveTenant: async (host) =>
        host === "alpha.test"
          ? { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" }
          : null,
    });
  });

  afterAll(async () => {
    await limited?.built.app.close();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
    const redis = createClient({
      url: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    });
    await redis.connect();
    const keys = await redis.keys("rl:open-data-public*");
    if (keys.length > 0) await redis.del(keys);
    await redis.quit();
  });

  it("returns 429 with Retry-After once the per-tenant quota is exhausted", async () => {
    // Token bucket capacity is at least 5 tokens, so the sixth rapid request
    // exceeds a 1/minute budget.
    const statuses: number[] = [];
    let retryAfter: string | undefined;
    for (let index = 0; index < 6; index += 1) {
      const response = await limited.built.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: { host: "alpha.test" },
      });
      statuses.push(response.statusCode);
      if (response.statusCode === 429) {
        retryAfter = response.headers["retry-after"] as string;
      }
    }
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses[5]).toBe(429);
    expect(retryAfter).toBeTruthy();
    expect(Number(retryAfter)).toBeGreaterThan(0);
  });
});

describe.skipIf(!integrationEnabled)("public open data service failures", () => {
  it("returns a generic 503 instead of an empty catalogue when the database fails", async () => {
    await migrateGeospatialTestDatabase();
    const keys = await createTestKeys();
    const tenant = newTenantFixture();
    const broken = await buildGeospatialApp({
      config: {
        port: 0,
        databaseUrl: "postgres://civitas:civitas@127.0.0.1:1/civitas_test",
        redisUrl: "redis://127.0.0.1:6379",
        publicKeyBase64: keys.publicKeyBase64,
        uploadDir: "/tmp",
        maxImportBytes: 4096,
        trustProxy: true,
        rateLimitPerMinute: 600,
        tenantConcurrencyLimit: 2,
        tenantQueueLimit: 20,
        identityUrl: "http://127.0.0.1:1",
        publicRateLimitPerMinute: 6000,
        publicClientRateLimitPerMinute: 6000,
        publicCatalogueMaxDatasets: 100,
      },
      redisUrl: null,
      resolveTenant: async () => ({
        tenantId: tenant.tenantId,
        status: "active",
        slug: "alpha",
        name: "Alpha",
      }),
      logLevel: "silent",
    });
    try {
      const response = await broken.app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: { host: "alpha.test" },
      });
      expect(response.statusCode).toBe(503);
      const body = response.json() as { error: { code: string } };
      expect(body.error.code).toBe("service_unavailable");
      // A failure must never be turned into an empty official catalogue.
      expect(response.body).not.toContain('"items":[]');
    } finally {
      await broken.app.close();
    }
  });

  it("fails closed with 503 when the quota backend fails, but degrades when only the cache fails", async () => {
    await migrateGeospatialTestDatabase();
    const tenant = newTenantFixture();
    const pool = createPool({
      connectionString: databaseUrl!,
      applicationName: "civitas-geospatial-public-test",
    });
    const resolveTenant = async () => ({
      tenantId: tenant.tenantId,
      status: "active",
      slug: "alpha",
      name: "Alpha",
    });
    const failingQuota = {
      consume: async () => {
        throw new Error("redis unavailable");
      },
    };
    const workingQuota = {
      consume: () => ({ allowed: true, retryAfterSeconds: 0 }),
    };
    try {
      const { app } = await createServiceApp({
        service: "geospatial-public-test",
        logLevel: "silent",
      });
      registerOpenDataPublicRoutes(app, {
        pool,
        resolveTenant,
        trustProxy: false,
        tenantQuota: failingQuota,
        clientQuota: workingQuota,
        cache: new OpenDataPublicCache(null),
        maxCatalogDatasets: 100,
      });
      const quotaFailure = await app.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: { host: "alpha.test" },
      });
      expect(quotaFailure.statusCode).toBe(503);
      await app.close();

      const { app: cacheApp } = await createServiceApp({
        service: "geospatial-public-test",
        logLevel: "silent",
      });
      const brokenCache = new OpenDataPublicCache(null);
      brokenCache.get = async () => {
        throw new Error("cache unavailable");
      };
      brokenCache.set = async () => {
        throw new Error("cache unavailable");
      };
      registerOpenDataPublicRoutes(cacheApp, {
        pool,
        resolveTenant,
        trustProxy: false,
        tenantQuota: workingQuota,
        clientQuota: workingQuota,
        cache: brokenCache,
        maxCatalogDatasets: 100,
      });
      const cacheFailure = await cacheApp.inject({
        method: "GET",
        url: `${PUBLIC}/datasets`,
        headers: { host: "alpha.test" },
      });
      // Cache failures degrade to the database path instead of failing the request.
      expect(cacheFailure.statusCode).toBe(200);
      await cacheApp.close();
    } finally {
      await pool.end();
    }
  });
});
