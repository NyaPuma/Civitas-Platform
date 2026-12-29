import { describe, expect, it } from "vitest";
import type { OpenDataDataset } from "@civitas/contracts";
import {
  datasetInputFromForm,
  datasetToFormState,
  openDataDatasetLinks,
  parsePublicOpenDataQuery,
  type OpenDataDatasetFormState,
} from "./open-data-client.ts";

const layerId = "11111111-1111-4111-8111-111111111111";
const datasetId = "22222222-2222-4222-8222-222222222222";

function formState(
  overrides: Partial<OpenDataDatasetFormState> = {},
): OpenDataDatasetFormState {
  return {
    slug: "road-network",
    title: "Road network",
    description: "Public road geometries",
    layerId,
    keywords: "roads, transport",
    categories: "transport",
    publisher: "Municipal Mapping Office",
    contact: "open-data@example.pt",
    minLon: "-9.6",
    minLat: "41",
    maxLon: "-8.4",
    maxLat: "41.3",
    temporalStart: "2024-01-01T00:00",
    temporalEnd: "2025-12-31T23:59",
    licence: "CC-BY-4.0",
    updateFrequency: "weekly",
    geojson: true,
    publicationDate: "2026-01-15T10:00",
    modificationDate: "2026-02-01T10:00",
    provenance: "Municipal GIS extract",
    allowedProperties: "name, length_m",
    ...overrides,
  };
}

describe("open data client contracts", () => {
  it("parses and bounds public catalogue filters", () => {
    const parsed = parsePublicOpenDataQuery({
      q: "roads",
      category: "transport",
      keyword: "network",
      limit: "10",
      offset: "20",
    });
    expect(parsed).toEqual({
      success: true,
      data: {
        q: "roads",
        category: "transport",
        keyword: "network",
        limit: 10,
        offset: 20,
      },
    });
    expect(
      parsePublicOpenDataQuery({ limit: "101" }).success,
    ).toBe(false);
    expect(parsePublicOpenDataQuery({ offset: "-1" }).success).toBe(false);
  });

  it("builds same-origin public metadata and bounded download links", () => {
    expect(openDataDatasetLinks("road-network")).toEqual({
      detail: "/open-data/datasets/road-network",
      dcat: "/api/public/open-data/dcat/datasets/road-network",
      ogcCollection: "/api/public/open-data/ogc/collections/road-network",
      ogcItems: "/api/public/open-data/ogc/collections/road-network/items",
      download: "/api/public/open-data/datasets/road-network/download",
    });
  });

  it("serializes every dataset metadata field into the staff contract", () => {
    const parsed = datasetInputFromForm(formState());
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      slug: "road-network",
      title: "Road network",
      layerId,
      keywords: ["roads", "transport"],
      categories: ["transport"],
      spatialCoverage: [-9.6, 41, -8.4, 41.3],
      temporalCoverage: {
        start: "2024-01-01T00:00:00.000Z",
        end: "2025-12-31T23:59:00.000Z",
      },
      licence: "CC-BY-4.0",
      updateFrequency: "weekly",
      formats: ["geojson"],
      format: "geojson",
      provenance: "Municipal GIS extract",
      allowedProperties: ["name", "length_m"],
    });
  });

  it("rejects invalid coverage, duplicate metadata and missing formats", () => {
    expect(
      datasetInputFromForm(
        formState({ minLon: "2", maxLon: "1" }),
      ).success,
    ).toBe(false);
    expect(
      datasetInputFromForm(formState({ keywords: "roads, roads" })).success,
    ).toBe(false);
    expect(datasetInputFromForm(formState({ geojson: false })).success).toBe(
      false,
    );
    expect(
      datasetInputFromForm(formState({ temporalStart: "2026-02-01T00:00", temporalEnd: "2026-01-01T00:00" })).success,
    ).toBe(false);
  });

  it("round-trips a staff dataset without exposing it to public views", () => {
    const dataset: OpenDataDataset = {
      id: datasetId,
      tenantId: "33333333-3333-4333-8333-333333333333",
      slug: "road-network",
      title: "Road network",
      description: null,
      layerId,
      keywords: [],
      categories: [],
      publisher: null,
      contact: "staff-only@example.pt",
      spatialCoverage: null,
      temporalCoverage: null,
      licence: "CC0-1.0",
      updateFrequency: "monthly",
      formats: ["geojson"],
      format: "geojson",
      publicationDate: null,
      modificationDate: null,
      provenance: { source: "Staff source" },
      allowedProperties: ["name"],
      status: "draft",
      version: 3,
      publishedAt: null,
      withdrawnAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    const state = datasetToFormState(dataset);
    expect(state.contact).toBe("staff-only@example.pt");
    expect(state.allowedProperties).toBe("name");
    expect(state.provenance).toBe('{\n  "source": "Staff source"\n}');
  });
});
