import { describe, expect, it } from "vitest";
import {
  openDataPublicItemsQuerySchema,
  openDataPublicListQuerySchema,
  type OpenDataPublicDataset,
} from "@civitas/contracts";
import {
  OGC_CONFORMANCE_CLASSES,
  buildOgcApiDefinition,
  buildOgcCollectionMetadata,
  buildOgcConformance,
  buildOgcLanding,
} from "../../src/routes/open-data-public.ts";

const dataset: OpenDataPublicDataset = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "road-network",
  title: "Road network",
  description: "Public road geometries",
  keywords: ["roads"],
  categories: ["transport"],
  publisher: "Municipal Mapping Office",
  spatialCoverage: [-9.6, 41.0, -8.4, 41.3],
  temporalCoverage: {
    start: "2024-01-01T00:00:00.000Z",
    end: null,
  },
  licence: "CC-BY-4.0",
  updateFrequency: "weekly",
  formats: ["geojson"],
  format: "geojson",
  publicationDate: null,
  modificationDate: null,
  publishedAt: "2026-01-15T10:00:00.000Z",
};

describe("OGC API - Features Core-shaped resources", () => {
  it("declares only the implemented, verifiable conformance classes", () => {
    // Evidence: 17-069r3 denotes its normative provisions with the URI
    // http://www.opengis.net/spec/ogcapi-features-1/1.0 (http scheme), while
    // OGC API - Common Part 2 (20-024) Table 1 lists the Collections
    // conformance class as https://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections.
    expect(buildOgcConformance()).toEqual({
      conformsTo: [
        "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core",
        "https://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections",
      ],
    });
    expect(OGC_CONFORMANCE_CLASSES).toHaveLength(2);
  });

  it("builds a landing page with only live links", () => {
    const landing = buildOgcLanding("https://alpha.test/public/open-data");
    const rels = landing.links.map((link) => link.rel);
    expect(rels).toContain("self");
    expect(rels).toContain("conformance");
    expect(rels).toContain("data");
    // Core requires an API definition link; a minimal service-doc resource is
    // published, while OpenAPI conformance (service-desc) is not claimed.
    expect(rels).toContain("service-doc");
    expect(rels).not.toContain("service-desc");
    for (const link of landing.links) {
      expect(link.href).toMatch(
        /^https:\/\/alpha\.test\/public\/open-data\/ogc/,
      );
    }
  });

  it("builds a minimal API definition without claiming OpenAPI conformance", () => {
    const definition = buildOgcApiDefinition(
      "https://alpha.test/public/open-data",
    ) as Record<string, unknown>;
    expect(definition.baseUrl).toBe(
      "https://alpha.test/public/open-data/ogc",
    );
    const resources = definition.resources as Array<Record<string, unknown>>;
    const items = resources.find((resource) =>
      String(resource.path).includes("items"),
    );
    expect(items).toBeDefined();
    expect(items!.parameters).toEqual(
      expect.arrayContaining(["bbox", "datetime", "limit", "offset"]),
    );
    // The definition is linked as service-doc only; no OpenAPI conformance
    // class is declared or implied by the document.
    expect(String(definition.note)).toContain("service-doc");
    expect(JSON.stringify(definition)).not.toContain("oas30");
  });

  it("builds collection metadata with CRS84 extent and live links", () => {
    const collection = buildOgcCollectionMetadata({
      dataset,
      selfUrl:
        "https://alpha.test/public/open-data/ogc/collections/road-network",
      itemsUrl:
        "https://alpha.test/public/open-data/ogc/collections/road-network/items",
      dcatUrl:
        "https://alpha.test/public/open-data/dcat/datasets/road-network",
    }) as Record<string, unknown>;
    expect(collection.id).toBe("road-network");
    expect(collection.title).toBe("Road network");
    expect(collection.description).toBe("Public road geometries");
    expect(collection.keywords).toEqual(["roads"]);
    expect(collection.extent).toEqual({
      spatial: {
        bbox: [[-9.6, 41.0, -8.4, 41.3]],
        crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
      },
      temporal: {
        interval: [["2024-01-01T00:00:00.000Z", null]],
        trs: "http://www.opengis.net/def/uom/ISO-8601/0/Gregorian",
      },
    });
    const links = collection.links as Array<Record<string, unknown>>;
    expect(links.map((link) => link.rel)).toEqual(
      expect.arrayContaining(["self", "items", "alternate"]),
    );
    expect(links.find((link) => link.rel === "items")?.type).toBe(
      "application/geo+json",
    );
  });

  it("omits extent when no coverage is published", () => {
    const collection = buildOgcCollectionMetadata({
      dataset: { ...dataset, spatialCoverage: null, temporalCoverage: null },
      selfUrl: "https://alpha.test/c",
      itemsUrl: "https://alpha.test/c/items",
      dcatUrl: "https://alpha.test/dcat/datasets/road-network",
    }) as Record<string, unknown>;
    expect(collection).not.toHaveProperty("extent");
  });
});

describe("public query validation", () => {
  it("accepts a CRS84 bbox and bounded pagination for items", () => {
    expect(
      openDataPublicItemsQuerySchema.parse({
        bbox: "-9.6,41.0,-8.4,41.3",
        limit: "10",
        offset: "20",
      }),
    ).toEqual({ bbox: [-9.6, 41.0, -8.4, 41.3], limit: 10, offset: 20 });
    for (const query of [
      { bbox: "not-a-bbox" },
      { bbox: "2,0,1,1" },
      { bbox: "0,0,1" },
      { limit: 0 },
      { limit: 101 },
      { offset: -1 },
    ]) {
      expect(openDataPublicItemsQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it("accepts catalogue list filters with bounded pagination", () => {
    expect(
      openDataPublicListQuerySchema.parse({
        q: "roads",
        category: "transport",
        keyword: "roads",
        limit: "10",
        offset: "0",
      }),
    ).toEqual({
      q: "roads",
      category: "transport",
      keyword: "roads",
      limit: 10,
      offset: 0,
    });
    expect(openDataPublicListQuerySchema.safeParse({ limit: 101 }).success).toBe(
      false,
    );
  });
});
