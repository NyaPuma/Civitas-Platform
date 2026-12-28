import { describe, expect, it } from "vitest";
import {
  buildOgcFeature,
  buildOgcItemsPage,
  projectPublicProperties,
  publicFeatureId,
  type PublicOpenDataFeature,
} from "../../src/open-data-features.ts";

describe("public feature property projection", () => {
  it("keeps only explicitly allowed properties", () => {
    const properties = {
      name: "Riverside park",
      length_m: 12.5,
      internal_code: "X9",
      owner_email: "owner@example.pt",
    };
    expect(projectPublicProperties(properties, ["name", "length_m"])).toEqual({
      name: "Riverside park",
      length_m: 12.5,
    });
  });

  it("omits allowed properties that are missing from the feature", () => {
    expect(projectPublicProperties({ name: "Park" }, ["name", "length_m"])).toEqual(
      { name: "Park" },
    );
  });

  it("returns an empty projection for an empty allowlist or missing properties", () => {
    expect(projectPublicProperties({ name: "Park" }, [])).toEqual({});
    expect(projectPublicProperties(null, ["name"])).toEqual({});
    expect(projectPublicProperties(undefined, ["name"])).toEqual({});
  });

  it("never mutates the source properties", () => {
    const properties = { name: "Park", secret: true };
    projectPublicProperties(properties, ["name"]);
    expect(properties).toEqual({ name: "Park", secret: true });
  });
});

describe("public feature identifiers", () => {
  it("prefers the source GeoJSON id when present", () => {
    expect(
      publicFeatureId({ id: "row-uuid", source_feature_id: "feature-1" }),
    ).toBe("feature-1");
  });

  it("falls back to the row UUID when the source id is missing", () => {
    expect(publicFeatureId({ id: "row-uuid", source_feature_id: null })).toBe(
      "row-uuid",
    );
  });
});

describe("OGC GeoJSON representations", () => {
  const feature: PublicOpenDataFeature = {
    type: "Feature",
    id: "feature-1",
    geometry: { type: "Point", coordinates: [-8.6, 41.1] },
    properties: { name: "Riverside park" },
  };

  it("builds a GeoJSON feature without links by default", () => {
    expect(buildOgcFeature(feature)).toEqual({
      type: "Feature",
      id: "feature-1",
      geometry: { type: "Point", coordinates: [-8.6, 41.1] },
      properties: { name: "Riverside park" },
    });
  });

  it("builds a feature collection with bounded pagination links", () => {
    const page = buildOgcItemsPage({
      features: [feature],
      hasMore: true,
      limit: 2,
      offset: 2,
      selfUrl: "https://alpha.test/public/open-data/ogc/collections/roads/items?limit=2&offset=2",
      collectionUrl: "https://alpha.test/public/open-data/ogc/collections/roads",
      pageUrl: (offset) =>
        `https://alpha.test/public/open-data/ogc/collections/roads/items?limit=2&offset=${offset}`,
      timeStamp: "2026-02-01T10:00:00.000Z",
    });
    expect(page.type).toBe("FeatureCollection");
    expect(page.features).toHaveLength(1);
    // numberMatched is omitted: the unbounded COUNT(*) query is removed and
    // only the bounded numberReturned plus navigation links are retained.
    expect(page).not.toHaveProperty("numberMatched");
    expect(page.numberReturned).toBe(1);
    expect(page.timeStamp).toBe("2026-02-01T10:00:00.000Z");
    const rels = page.links.map((link) => link.rel);
    expect(rels).toContain("self");
    expect(rels).toContain("collection");
    expect(rels).toContain("next");
    expect(rels).toContain("prev");
    expect(page.links.find((link) => link.rel === "next")?.href).toBe(
      "https://alpha.test/public/open-data/ogc/collections/roads/items?limit=2&offset=4",
    );
    expect(page.links.find((link) => link.rel === "prev")?.href).toBe(
      "https://alpha.test/public/open-data/ogc/collections/roads/items?limit=2&offset=0",
    );
  });

  it("omits next on the last page and prev on the first page", () => {
    const first = buildOgcItemsPage({
      features: [feature],
      hasMore: true,
      limit: 2,
      offset: 0,
      selfUrl: "https://alpha.test/items?limit=2&offset=0",
      collectionUrl: "https://alpha.test/collection",
      pageUrl: (offset) => `https://alpha.test/items?limit=2&offset=${offset}`,
      timeStamp: "2026-02-01T10:00:00.000Z",
    });
    expect(first.links.map((link) => link.rel)).not.toContain("prev");
    expect(first.links.map((link) => link.rel)).toContain("next");

    const last = buildOgcItemsPage({
      features: [feature],
      hasMore: false,
      limit: 2,
      offset: 2,
      selfUrl: "https://alpha.test/items?limit=2&offset=2",
      collectionUrl: "https://alpha.test/collection",
      pageUrl: (offset) => `https://alpha.test/items?limit=2&offset=${offset}`,
      timeStamp: "2026-02-01T10:00:00.000Z",
    });
    expect(last.links.map((link) => link.rel)).toContain("prev");
    expect(last.links.map((link) => link.rel)).not.toContain("next");
  });
});
