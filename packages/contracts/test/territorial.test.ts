import { describe, expect, it } from "vitest";
import {
  TERRITORIAL_MAX_VERTICES,
  createTerritorialAssessmentRequestSchema,
  retryTerritorialAssessmentRequestSchema,
  territorialAnalysisSchema,
  territorialAssessmentSummarySchema,
  updateTerritorialAssessmentRequestSchema,
} from "../src/territorial.ts";

const SQUARE = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-8.7, 41.1],
      [-8.6, 41.1],
      [-8.6, 41.2],
      [-8.7, 41.2],
      [-8.7, 41.1],
    ],
  ],
};

describe("territorial assessment contract", () => {
  it("accepts a bounded polygon with title and optional notes", () => {
    const parsed = createTerritorialAssessmentRequestSchema.parse({
      title: "  Riverside parcel  ",
      geometry: SQUARE,
    });
    expect(parsed.title).toBe("Riverside parcel");
    expect(parsed.notes).toBeUndefined();
  });

  it("rejects non-areal geometries and out-of-range coordinates", () => {
    expect(
      createTerritorialAssessmentRequestSchema.safeParse({
        title: "Point is not a site",
        geometry: { type: "Point", coordinates: [-8.6, 41.1] },
      }).success,
    ).toBe(false);
    expect(
      createTerritorialAssessmentRequestSchema.safeParse({
        title: "Off the map",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [200, 41],
              [201, 41],
              [201, 42],
              [200, 41],
            ],
          ],
        },
      }).success,
    ).toBe(false);
  });

  it("rejects polygons above the vertex cap", () => {
    const ring: number[][] = [];
    for (let i = 0; i < TERRITORIAL_MAX_VERTICES + 1; i += 1) {
      ring.push([-8.7 + (i % 100) * 0.0001, 41.1 + Math.floor(i / 100) * 0.0001]);
    }
    ring.push(ring[0]!);
    expect(
      createTerritorialAssessmentRequestSchema.safeParse({
        title: "Too many vertices",
        geometry: { type: "Polygon", coordinates: [ring] },
      }).success,
    ).toBe(false);
  });

  it("requires a real change and a version on updates", () => {
    expect(
      updateTerritorialAssessmentRequestSchema.safeParse({ expectedVersion: 1 })
        .success,
    ).toBe(false);
    expect(
      updateTerritorialAssessmentRequestSchema.safeParse({
        status: "reviewed",
        expectedVersion: 1,
      }).success,
    ).toBe(true);
  });

  it("requires a version to retry a failed analysis", () => {
    expect(
      retryTerritorialAssessmentRequestSchema.safeParse({}).success,
    ).toBe(false);
    expect(
      retryTerritorialAssessmentRequestSchema.safeParse({ expectedVersion: 3 })
        .success,
    ).toBe(true);
  });

  it("describes queued assessments without analysis values", () => {
    const queued = territorialAssessmentSummarySchema.parse({
      id: crypto.randomUUID(),
      reference: "TA-2026-ABCDEF12",
      title: "Queued site",
      analysisStatus: "queued",
      analysisError: null,
      status: null,
      areaM2: null,
      areaHa: null,
      layerIntersectionCount: null,
      riskIntersectionCount: null,
      version: 1,
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z",
    });
    expect(queued.status).toBeNull();
    expect(queued.areaM2).toBeNull();
  });

  it("parses both legacy snapshots and snapshots with limit metadata", () => {
    const legacy = territorialAnalysisSchema.parse({
      analysisVersion: 1,
      layerIntersections: [],
      riskIntersections: [],
    });
    expect(legacy.limits).toBeUndefined();
    const bounded = territorialAnalysisSchema.parse({
      analysisVersion: 1,
      layerIntersections: [],
      riskIntersections: [],
      limits: {
        layerLimit: 200,
        riskLimit: 100,
        layerTruncated: true,
        riskTruncated: false,
      },
    });
    expect(bounded.limits?.layerTruncated).toBe(true);
  });
});
