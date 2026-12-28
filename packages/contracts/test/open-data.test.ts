import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  OPEN_DATA_DISTRIBUTION_FORMATS,
  OPEN_DATA_EXPORT_STATES,
  OPEN_DATA_LICENCES,
  OPEN_DATA_MAX_PROPERTY_ALLOWLIST_SIZE,
  OPEN_DATA_PUBLICATION_STATES,
  OPEN_DATA_UPDATE_FREQUENCIES,
  openDataDatasetInputSchema,
  openDataDatasetListResponseSchema,
  openDataDatasetSchema,
  openDataExportJobSchema,
  openDataFeatureQuerySchema,
  openDataPublicDatasetSchema,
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
  licence: "CC-BY-4.0",
  updateFrequency: "weekly",
  format: "geojson",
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
    expect(OPEN_DATA_DISTRIBUTION_FORMATS).toEqual(["geojson"]);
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
      openDataDatasetInputSchema.safeParse({ ...input, format: "csv" }).success,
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
    });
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
