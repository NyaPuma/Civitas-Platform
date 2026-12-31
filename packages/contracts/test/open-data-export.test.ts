import { describe, expect, it } from "vitest";
import {
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES,
  buildOpenDataExportRequestedEvent,
  openDataExportObjectKey,
  openDataFeaturesToCsv,
  openDataPublicExportSchema,
} from "../src/index.ts";

const tenantId = "11111111-1111-4111-8111-111111111111";
const datasetId = "22222222-2222-4222-8222-222222222222";
const exportId = "33333333-3333-4333-8333-333333333333";
const timestamp = "2026-03-01T10:00:00.000Z";

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: exportId,
    tenantId,
    datasetId,
    status: "completed",
    format: "geojson",
    featureCount: 2,
    bytes: 123,
    errorSummary: null,
    storageKey: openDataExportObjectKey(tenantId, exportId),
    downloadUrl: null,
    createdAt: timestamp,
    startedAt: timestamp,
    completedAt: timestamp,
    ...overrides,
  };
}

describe("open data export contracts", () => {
  it("derives an isolated object key and a public projection without internal fields", () => {
    const key = openDataExportObjectKey(tenantId, exportId);
    expect(key).toBe(`${tenantId}/open-data/exports/${exportId}.geojson`);

    const parsed = openDataPublicExportSchema.parse(
      job({ downloadUrl: "https://downloads.test/signed?expires=60" }),
    );
    expect(parsed).toEqual({
      id: exportId,
      status: "completed",
      format: "geojson",
      featureCount: 2,
      bytes: 123,
      errorSummary: null,
      downloadUrl: "https://downloads.test/signed?expires=60",
      createdAt: timestamp,
      startedAt: timestamp,
      completedAt: timestamp,
    });
    expect(parsed).not.toHaveProperty("tenantId");
    expect(parsed).not.toHaveProperty("datasetId");
    expect(parsed).not.toHaveProperty("storageKey");
  });

  it("allows only bounded generic failure summaries in the public projection", () => {
    expect(
      openDataPublicExportSchema.safeParse(
        job({
          status: "failed",
          errorSummary: OPEN_DATA_EXPORT_FAILURE_SUMMARIES.storage,
          downloadUrl: null,
        }),
      ).success,
    ).toBe(true);
    expect(
      openDataPublicExportSchema.safeParse(
        job({
          status: "failed",
          errorSummary: "secret database detail",
          downloadUrl: null,
        }),
      ).success,
    ).toBe(false);
  });

  it("derives csv/json keys and serializes features to escaped csv", () => {
    expect(openDataExportObjectKey(tenantId, exportId, "csv")).toContain(".csv");
    expect(openDataExportObjectKey(tenantId, exportId, "json")).toContain(".json");
    const csv = openDataFeaturesToCsv(
      [
        {
          id: "f1",
          geometry: { type: "Point", coordinates: [0, 1] },
          properties: { name: 'A, "quoted"', seats: 12 },
        },
      ],
      ["name", "seats"],
    );
    expect(csv).toBe(
      'id,name,seats,geometry\r\nf1,"A, ""quoted""",12,"{""type"":""Point"",""coordinates"":[0,1]}"\r\n',
    );
  });

  it("keeps the export request envelope identifier-only", () => {
    const event = buildOpenDataExportRequestedEvent(
      tenantId,
      datasetId,
      exportId,
    );
    expect(event.data).toEqual({ datasetId, exportId });
    expect(event.aggregate).toMatchObject({ id: exportId });
    expect(JSON.stringify(event)).not.toContain("storageKey");
  });
});
