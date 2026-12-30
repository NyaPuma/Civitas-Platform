import { describe, expect, it } from "vitest";
import type { SupportPoint } from "@civitas/contracts";
import {
  supportPointColor,
  supportPointsToFeatureCollection,
} from "../lib/support-points-map.ts";

const point: SupportPoint = {
  id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  name: "Riverside pavilion",
  kind: "shelter",
  address: "Riverside avenue 12",
  contact: null,
  capacity: 150,
  occupiedCount: 0,
  allowsAnimals: false,
  suppliesNote: null,
  fillLevelPercent: null,
  active: true,
  lon: -8.6,
  lat: 41.2,
  version: 1,
  createdAt: "2026-12-18T00:00:00.000Z",
  updatedAt: "2026-12-18T00:00:00.000Z",
};

describe("support point map data", () => {
  it("maps points to a GeoJSON feature collection", () => {
    const collection = supportPointsToFeatureCollection([point]);
    expect(collection.type).toBe("FeatureCollection");
    expect(collection.features).toHaveLength(1);
    expect(collection.features[0]?.geometry).toEqual({
      type: "Point",
      coordinates: [-8.6, 41.2],
    });
    expect(collection.features[0]?.properties).toEqual({
      kind: "shelter",
      name: "Riverside pavilion",
    });
  });

  it("returns an empty collection without points", () => {
    expect(supportPointsToFeatureCollection([]).features).toEqual([]);
  });

  it("has a colour per kind with a fallback", () => {
    expect(supportPointColor("shelter")).toMatch(/^#/);
    expect(supportPointColor("unknown")).toBe(supportPointColor("other"));
  });
});
