import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  OPEN_DATA_DISTRIBUTION_FORMATS,
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  OPEN_DATA_EXPORT_STATES,
  OPEN_DATA_LICENCES,
  OPEN_DATA_MAX_LIST_LIMIT,
  OPEN_DATA_MAX_PROPERTY_ALLOWLIST_SIZE,
  OPEN_DATA_PUBLICATION_STATES,
  OPEN_DATA_UPDATE_FREQUENCIES,
  openDataDatasetInputSchema,
  openDataDatasetListResponseSchema,
  openDataDatasetSchema,
  openDataDatasetUpdateSchema,
  openDataExportJobSchema,
  openDataFeatureQuerySchema,
  openDataPublicDatasetSchema,
  openDataDatetimeSchema,
  openDataPublicItemsQuerySchema,
  openDataPublicListQuerySchema,
} from "../src/index.ts";
import {
  buildOpenDataExportRequestedEvent,
  EVENT_TYPES,
  eventEnvelopeSchema,
} from "../src/events.ts";

const tenantId = randomUUID();
const layerId = randomUUID();
const datasetId = randomUUID();
const exportId = randomUUID();
const timestamp = "2026-12-28T12:00:00.000Z";

const input = {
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
};

const dataset = {
  ...input,
  id: datasetId,
  tenantId,
  status: "published",
  version: 2,
  publishedAt: timestamp,
  withdrawnAt: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

describe("open-data contracts", () => {
  it("defines the publication, licence, frequency and format values", () => {
    expect(OPEN_DATA_PUBLICATION_STATES).toEqual([
      "draft",
      "published",
      "withdrawn",
    ]);
    expect(OPEN_DATA_LICENCES).toEqual(["CC-BY-4.0", "CC0-1.0", "OGL-3.0"]);
    expect(OPEN_DATA_UPDATE_FREQUENCIES).toEqual([
      "continuous",
      "daily",
      "weekly",
      "monthly",
      "quarterly",
      "yearly",
      "irregular",
    ]);
    expect(OPEN_DATA_DISTRIBUTION_FORMATS).toEqual(["geojson", "json", "csv"]);
    expect(openDataDatasetInputSchema.safeParse(input).success).toBe(true);
    expect(
      openDataDatasetInputSchema.safeParse({ ...input, licence: " proprietary " })
        .success,
    ).toBe(false);
    expect(
      openDataDatasetInputSchema.safeParse({ ...input, updateFrequency: "hourly" })
        .success,
    ).toBe(false);
    expect(
      openDataDatasetInputSchema.safeParse({ ...input, format: "xml" }).success,
    ).toBe(false);
  });

  it("accepts only safe, bounded property allowlists", () => {
    expect(
      openDataDatasetInputSchema.safeParse({
        ...input,
        allowedProperties: ["name", "_private", "field2"],
      }).success,
    ).toBe(true);
    for (const allowedProperties of [
      [""],
      [" "],
      ["1name"],
      ["not-safe"],
      ["name;drop"],
      ["two words"],
      Array.from(
        { length: OPEN_DATA_MAX_PROPERTY_ALLOWLIST_SIZE + 1 },
        (_, index) => `field_${index}`,
      ),
    ]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, allowedProperties })
          .success,
      ).toBe(false);
    }
  });

  it("validates the complete catalogue metadata and coverage model", () => {
    const parsed = openDataDatasetInputSchema.parse(input);
    expect(parsed).toMatchObject({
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
    });

    expect(openDataDatasetUpdateSchema.parse({ title: "Changed" })).toEqual({
      title: "Changed",
    });

    for (const keywords of [
      [""],
      ["roads", "roads"],
      ["x".repeat(101)],
      Array.from({ length: 51 }, (_, index) => `keyword_${index}`),
      [42],
    ]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, keywords }).success,
      ).toBe(false);
    }
    for (const categories of [
      [" "],
      ["x".repeat(101)],
      Array.from({ length: 51 }, (_, index) => `category_${index}`),
      [null],
    ]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, categories }).success,
      ).toBe(false);
    }
    for (const publisher of ["", " ", "x".repeat(201), 42]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, publisher }).success,
      ).toBe(false);
    }
    for (const contact of ["", " ", "x".repeat(321), false]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, contact }).success,
      ).toBe(false);
    }

    for (const spatialCoverage of [
      [-181, 41, -8, 42],
      [0, -91, 1, 1],
      [0, 0, 181, 1],
      [0, 0, 1, 91],
      [2, 0, 1, 1],
      [0, 2, 1, 1],
      [0, 0, 1],
      [0, 0, Number.NaN, 1],
      [0, 0, Number.POSITIVE_INFINITY, 1],
    ]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, spatialCoverage })
          .success,
      ).toBe(false);
    }
    for (const temporalCoverage of [
      {
        start: "2026-01-02T00:00:00.000Z",
        end: "2026-01-01T00:00:00.000Z",
      },
      { start: "not-a-date", end: "2026-01-01T00:00:00.000Z" },
      { start: "2026-01-01T00:00:00.000Z" },
      { start: 42, end: "2026-01-01T00:00:00.000Z" },
    ]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, temporalCoverage })
          .success,
      ).toBe(false);
    }
    expect(
      openDataDatasetInputSchema.safeParse({
        ...input,
        temporalCoverage: { start: "2026-01-01T00:00:00.000Z", end: null },
      }).success,
    ).toBe(true);

    for (const field of ["publicationDate", "modificationDate"] as const) {
      expect(
        openDataDatasetInputSchema.safeParse({
          ...input,
          [field]: "not-a-date",
        }).success,
      ).toBe(false);
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, [field]: null })
          .success,
      ).toBe(true);
    }

    expect(
      openDataDatasetInputSchema.safeParse({
        ...input,
        provenance: "Extracted from the municipal GIS",
      }).success,
    ).toBe(true);
    for (const provenance of [
      "",
      {},
      { source: { nested: true } },
      { source: "x".repeat(2001) },
      Object.fromEntries(
        Array.from({ length: 21 }, (_, index) => [`key_${index}`, "value"]),
      ),
    ]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, provenance }).success,
      ).toBe(false);
    }

    for (const formats of [
      [],
      ["xml"],
      ["geojson", "geojson"],
      Array.from({ length: 11 }, () => "geojson"),
    ]) {
      expect(
        openDataDatasetInputSchema.safeParse({ ...input, formats }).success,
      ).toBe(false);
    }
    const withoutFormats = Object.fromEntries(
      Object.entries(input).filter(([key]) => key !== "formats"),
    );
    expect(openDataDatasetInputSchema.parse(withoutFormats).formats).toEqual([
      "geojson",
    ]);
  });

  it("models tenant ownership, publication state and bounded list metadata", () => {
    expect(openDataDatasetSchema.parse(dataset)).toMatchObject({
      id: datasetId,
      tenantId,
      layerId,
      status: "published",
      version: 2,
    });
    expect(
      openDataDatasetSchema.safeParse({ ...dataset, status: "archived" }).success,
    ).toBe(false);
    expect(
      openDataDatasetSchema.safeParse({ ...dataset, version: 0 }).success,
    ).toBe(false);

    const response = openDataDatasetListResponseSchema.parse({
      items: [dataset],
      pagination: { total: 1, limit: 50, offset: 0, hasMore: false },
    });
    expect(response.items).toHaveLength(1);
    expect(
      openDataDatasetListResponseSchema.safeParse({
        items: [],
        pagination: { total: 0, limit: 101, offset: 0, hasMore: false },
      }).success,
    ).toBe(false);
    expect(
      openDataDatasetListResponseSchema.safeParse({
        items: [],
        pagination: { total: 0, limit: 50, offset: -1, hasMore: false },
      }).success,
    ).toBe(false);
  });

  it("exposes a public projection without staff-only fields", () => {
    const publicDataset = openDataPublicDatasetSchema.parse(dataset);
    expect(publicDataset).toMatchObject({
      id: datasetId,
      slug: "road-network",
      title: "Road network",
      licence: "CC-BY-4.0",
      format: "geojson",
      formats: ["geojson"],
      keywords: ["roads", "transport"],
      categories: ["transport", "reference"],
      publisher: "Municipal Mapping Office",
      spatialCoverage: [-9.6, 41.0, -8.4, 41.3],
      temporalCoverage: {
        start: "2024-01-01T00:00:00.000Z",
        end: "2025-12-31T23:59:59.999Z",
      },
      publicationDate: "2026-01-15T10:00:00.000Z",
      modificationDate: "2026-02-01T10:00:00.000Z",
    });
    expect(publicDataset).not.toHaveProperty("contact");
    expect(publicDataset).not.toHaveProperty("provenance");
    expect(publicDataset).not.toHaveProperty("tenantId");
    expect(publicDataset).not.toHaveProperty("layerId");
    expect(publicDataset).not.toHaveProperty("allowedProperties");
    expect(publicDataset).not.toHaveProperty("status");
  });

  it("bounds feature pagination and validates spatial bounding boxes", () => {
    expect(openDataFeatureQuerySchema.parse({})).toMatchObject({
      limit: 50,
      offset: 0,
    });
    expect(
      openDataFeatureQuerySchema.parse({
        limit: "100",
        offset: "2",
        bbox: [-180, -90, 180, 90],
      }),
    ).toMatchObject({ limit: 100, offset: 2 });
    for (const query of [
      { limit: 0 },
      { limit: 101 },
      { offset: -1 },
      { bbox: [0, 0, 1] },
      { bbox: [0, 0, 1, 1, 2] },
      { bbox: [-181, 0, 0, 1] },
      { bbox: [0, -91, 1, 1] },
      { bbox: [2, 0, 1, 1] },
      { bbox: [0, 2, 1, 1] },
      { bbox: [0, 0, Number.POSITIVE_INFINITY, 1] },
      { bbox: [0, 0, Number.NaN, 1] },
    ]) {
      expect(openDataFeatureQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it("models export states and builds a valid export request envelope", () => {
    expect(OPEN_DATA_EXPORT_STATES).toEqual([
      "queued",
      "running",
      "completed",
      "failed",
    ]);
    const validJob = {
      id: exportId,
      tenantId,
      datasetId,
      status: "queued",
      format: "geojson",
      featureCount: 10,
      bytes: 1024,
      errorSummary: null,
      storageKey: null,
      downloadUrl: null,
      createdAt: timestamp,
      startedAt: null,
      completedAt: null,
    };
    for (const status of OPEN_DATA_EXPORT_STATES) {
      expect(
        openDataExportJobSchema.safeParse({ ...validJob, status }).success,
      ).toBe(true);
    }
    expect(
      openDataExportJobSchema.safeParse({ ...validJob, status: "cancelled" })
        .success,
    ).toBe(false);

    expect(EVENT_TYPES).toContain("geospatial.open-data-export.requested");
    const event = buildOpenDataExportRequestedEvent(
      tenantId,
      datasetId,
      exportId,
    );
    expect(event.eventType).toBe("geospatial.open-data-export.requested");
    expect(event.tenantId).toBe(tenantId);
    expect(event.aggregate).toMatchObject({ id: exportId, version: 1 });
    expect(event.data).toMatchObject({ datasetId, exportId });
    expect(eventEnvelopeSchema.parse(event)).toEqual(event);
  });
});

describe("public catalogue query contracts", () => {
  it("parses public dataset list filters with bounded pagination", () => {
    expect(openDataPublicListQuerySchema.parse({})).toEqual({
      limit: OPEN_DATA_DEFAULT_LIST_LIMIT,
      offset: 0,
    });
    expect(
      openDataPublicListQuerySchema.parse({
        q: "  roads  ",
        category: "transport",
        keyword: "roads",
        limit: "10",
        offset: "20",
      }),
    ).toEqual({
      q: "roads",
      category: "transport",
      keyword: "roads",
      limit: 10,
      offset: 20,
    });
    for (const query of [
      { limit: 0 },
      { limit: OPEN_DATA_MAX_LIST_LIMIT + 1 },
      { offset: -1 },
      { category: "" },
      { keyword: " " },
      { q: "x".repeat(201) },
      { category: "x".repeat(101) },
    ]) {
      expect(openDataPublicListQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it("parses OGC items queries with CRS84 bbox strings", () => {
    expect(openDataPublicItemsQuerySchema.parse({})).toEqual({
      limit: OPEN_DATA_DEFAULT_LIST_LIMIT,
      offset: 0,
    });
    expect(
      openDataPublicItemsQuerySchema.parse({
        bbox: "-9.6,41.0,-8.4,41.3",
        limit: "5",
        offset: "10",
      }),
    ).toEqual({ bbox: [-9.6, 41.0, -8.4, 41.3], limit: 5, offset: 10 });
    for (const bbox of [
      "1,2,3",
      "a,b,c,d",
      "2,0,1,1",
      "0,2,1,1",
      "181,0,0,1",
      "0,91,0,1",
      "-9.6,41.0,-8.4,41.3,extra",
    ]) {
      expect(
        openDataPublicItemsQuerySchema.safeParse({ bbox }).success,
      ).toBe(false);
    }
    expect(openDataPublicItemsQuerySchema.safeParse({ limit: 0 }).success).toBe(
      false,
    );
    expect(
      openDataPublicItemsQuerySchema.safeParse({
        limit: OPEN_DATA_MAX_LIST_LIMIT + 1,
      }).success,
    ).toBe(false);
    expect(openDataPublicItemsQuerySchema.safeParse({ offset: -1 }).success).toBe(
      false,
    );
  });

  it("validates the OGC datetime parameter", () => {
    for (const datetime of [
      "2024-06-01",
      "2024-06-01T10:00:00Z",
      "2024-06-01T10:00:00+02:00",
      "2024-01-01/2024-12-31",
      "2024-01-01T00:00:00Z/2024-12-31T23:59:59Z",
      "2024-01-01/",
      "/2024-12-31",
    ]) {
      expect(openDataDatetimeSchema.safeParse(datetime).success).toBe(true);
      expect(
        openDataPublicItemsQuerySchema.safeParse({ datetime }).success,
      ).toBe(true);
    }
    for (const datetime of [
      "not-a-date",
      "2024-13-01",
      "2024-02-30",
      "2024-01-01T25:00:00Z",
      "2024-01-01/2023-01-01",
      "/",
      "2024-01-01/2024-02-01/2024-03-01",
      "2024-01-01T10:00:00",
    ]) {
      expect(openDataDatetimeSchema.safeParse(datetime).success).toBe(false);
      expect(
        openDataPublicItemsQuerySchema.safeParse({ datetime }).success,
      ).toBe(false);
    }
  });
});
