import { describe, expect, it } from "vitest";
import {
  TERRITORIAL_MAX_VERTICES,
  createTerritorialAssessmentRequestSchema,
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
});
