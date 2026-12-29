import { describe, expect, it } from "vitest";
import type { OpenDataPublicDataset } from "@civitas/contracts";
import {
  DCAT_AP_3_0_1_CONTEXT,
  buildDcatCatalog,
  buildDcatDataset,
} from "../../src/open-data-dcat.ts";

const dataset: OpenDataPublicDataset = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "road-network",
  title: "Road network",
  description: "Public road geometries",
  keywords: ["roads", "transport"],
  categories: ["transport", "reference"],
  publisher: "Municipal Mapping Office",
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
  publishedAt: "2026-01-15T10:00:00.000Z",
};

const links = {
  datasetUrl: "https://alpha.test/public/open-data/dcat/datasets/road-network",
  itemsUrl:
    "https://alpha.test/public/open-data/ogc/collections/road-network/items",
};

describe("DCAT-AP 3.0.1 dataset JSON-LD", () => {
  it("maps public metadata to DCAT dataset fields", () => {
    const dcat = buildDcatDataset(dataset, links) as Record<string, unknown>;
    // The standalone dataset node is processable JSON-LD on its own.
    expect(dcat["@context"]).toBe(DCAT_AP_3_0_1_CONTEXT);
    expect(dcat["@type"]).toBe("dcat:Dataset");
    expect(dcat["@id"]).toBe(links.datasetUrl);
    expect(dcat["dct:title"]).toBe("Road network");
    expect(dcat["dct:description"]).toBe("Public road geometries");
    expect(dcat["dcat:keyword"]).toEqual(["roads", "transport"]);
    // dcat:theme has range skos:Concept in DCAT(-AP); plain category literals
    // are not emitted as themes.
    expect(dcat).not.toHaveProperty("dcat:theme");
    expect(dcat["dct:publisher"]).toEqual({
      "@type": "foaf:Agent",
      "foaf:name": "Municipal Mapping Office",
    });
    expect(dcat["dct:license"]).toBe(
      "https://creativecommons.org/licenses/by/4.0/",
    );
    expect(dcat["dct:issued"]).toBe("2026-01-15T10:00:00.000Z");
    expect(dcat["dct:modified"]).toBe("2026-02-01T10:00:00.000Z");
    expect(dcat["dct:accrualPeriodicity"]).toEqual({
      "@id": "http://purl.org/cld/freq/weekly",
    });
    expect(dcat["dct:spatial"]).toEqual({
      "@type": "dct:Location",
      "dcat:bbox": "-9.6 41 -8.4 41.3",
    });
    expect(dcat["dct:temporal"]).toEqual({
      "@type": "dct:Period",
      "schema:startDate": "2024-01-01T00:00:00.000Z",
      "schema:endDate": "2025-12-31T23:59:59.999Z",
    });
    const distributions = dcat["dcat:distribution"] as Array<
      Record<string, unknown>
    >;
    expect(distributions).toHaveLength(1);
    expect(distributions[0]!["@type"]).toBe("dcat:Distribution");
    // Only the standard, verifiable Distribution fields are emitted: the live
    // API access URL and its media type. No download URL (Task 6 owns export
    // execution) and no unverified endpoint description fields.
    expect(distributions[0]!["dcat:accessURL"]).toEqual({
      "@id": links.itemsUrl,
    });
    expect(distributions[0]!["dcat:mediaType"]).toBe("application/geo+json");
    expect(distributions[0]).not.toHaveProperty("dcat:endpointURL");
    expect(distributions[0]).not.toHaveProperty("dcat:endpointDescription");
    expect(distributions[0]).not.toHaveProperty("dcat:downloadURL");
  });

  it("maps every supported licence and update frequency", () => {
    const expectations: Array<[string, string, string]> = [
      ["CC-BY-4.0", "weekly", "https://creativecommons.org/licenses/by/4.0/"],
      ["CC0-1.0", "daily", "https://creativecommons.org/publicdomain/zero/1.0/"],
      [
        "OGL-3.0",
        "yearly",
        "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
      ],
    ];
    for (const [licence, frequency, licenceUrl] of expectations) {
      const dcat = buildDcatDataset(
        { ...dataset, licence: licence as never, updateFrequency: frequency as never },
        links,
      ) as Record<string, unknown>;
      expect(dcat["dct:license"]).toBe(licenceUrl);
    }
    const frequencies: Array<[string, string]> = [
      ["continuous", "http://purl.org/cld/freq/continuous"],
      ["daily", "http://purl.org/cld/freq/daily"],
      ["monthly", "http://purl.org/cld/freq/monthly"],
      ["quarterly", "http://purl.org/cld/freq/quarterly"],
      ["yearly", "http://purl.org/cld/freq/annual"],
      ["irregular", "http://purl.org/cld/freq/irregular"],
    ];
    for (const [frequency, uri] of frequencies) {
      const dcat = buildDcatDataset(
        { ...dataset, updateFrequency: frequency as never },
        links,
      ) as Record<string, unknown>;
      expect(dcat["dct:accrualPeriodicity"]).toEqual({ "@id": uri });
    }
  });

  it("never exposes staff-only fields, PII or download links", () => {
    const serialized = JSON.stringify(buildDcatDataset(dataset, links));
    for (const forbidden of [
      "contact",
      "provenance",
      "tenantId",
      "layerId",
      "allowedProperties",
      "open-data@example.pt",
      "Municipal GIS",
      "downloadURL",
      "11111111-1111-4111-8111-111111111111",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("omits optional fields when metadata is absent", () => {
    const minimal: OpenDataPublicDataset = {
      ...dataset,
      description: null,
      keywords: [],
      categories: [],
      publisher: null,
      spatialCoverage: null,
      temporalCoverage: null,
      publicationDate: null,
      modificationDate: null,
      publishedAt: null,
    };
    const dcat = buildDcatDataset(minimal, links) as Record<string, unknown>;
    for (const field of [
      "dct:description",
      "dcat:keyword",
      "dcat:theme",
      "dct:publisher",
      "dct:spatial",
      "dct:temporal",
      "dct:issued",
      "dct:modified",
    ]) {
      expect(dcat).not.toHaveProperty(field);
    }
    expect(dcat["dct:license"]).toBe(
      "https://creativecommons.org/licenses/by/4.0/",
    );
    expect(dcat["dcat:distribution"]).toBeDefined();
  });
});

describe("DCAT-AP 3.0.1 catalog JSON-LD", () => {
  it("builds a catalog with the DCAT-AP 3.0.1 context and embedded datasets", () => {
    const catalog = buildDcatCatalog({
      datasets: [dataset],
      baseUrl: "https://alpha.test/public/open-data",
      title: "Alpha open data catalogue",
      publisherName: "Alpha",
      datasetUrl: (slug) =>
        `https://alpha.test/public/open-data/dcat/datasets/${slug}`,
      itemsUrl: (slug) =>
        `https://alpha.test/public/open-data/ogc/collections/${slug}/items`,
    }) as Record<string, unknown>;
    expect(catalog["@context"]).toBe(DCAT_AP_3_0_1_CONTEXT);
    expect(DCAT_AP_3_0_1_CONTEXT).toContain("DCAT-AP/releases/3.0.1");
    expect(catalog["@type"]).toBe("dcat:Catalog");
    expect(catalog["@id"]).toBe("https://alpha.test/public/open-data/dcat");
    expect(catalog["dct:title"]).toBe("Alpha open data catalogue");
    expect(catalog["dct:publisher"]).toEqual({
      "@type": "foaf:Agent",
      "foaf:name": "Alpha",
    });
    const datasets = catalog["dcat:dataset"] as Array<Record<string, unknown>>;
    expect(datasets).toHaveLength(1);
    expect(datasets[0]!["@type"]).toBe("dcat:Dataset");
    expect(datasets[0]!["@id"]).toBe(links.datasetUrl);
    // No certification or conformance claims are made by the catalogue.
    expect(JSON.stringify(catalog)).not.toContain("certif");
  });
});
