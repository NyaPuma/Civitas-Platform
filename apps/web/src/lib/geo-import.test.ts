import { describe, expect, it } from "vitest";
import { convertImportText, csvTextToNdjson, geoJsonTextToNdjson } from "./geo-import.ts";

describe("geo import conversion", () => {
  it("converts a FeatureCollection to NDJSON lines", () => {
    const input = JSON.stringify({
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "Point", coordinates: [-8.62, 41.16] }, properties: { name: "A" } },
        { type: "Feature", geometry: { type: "Point", coordinates: [-8.63, 41.17] }, properties: { name: "B" }, id: 7 },
      ],
    });
    const converted = geoJsonTextToNdjson(input);
    expect(converted.count).toBe(2);
    const lines = converted.ndjson.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines[0]?.properties).toEqual({ name: "A" });
    expect(lines[1]?.id).toBe(7);
  });

  it("converts semicolon CSV with lon/lat columns to point features", () => {
    const csv = "nome;longitude;latitude\nEscola;-8,62;41,16\nFarmácia;-8,65;41,18\n";
    const converted = csvTextToNdjson(csv);
    expect(converted.count).toBe(2);
    const first = JSON.parse(converted.ndjson.trim().split("\n")[0]!) as {
      geometry: { coordinates: number[] };
      properties: Record<string, string>;
    };
    expect(first.geometry.coordinates).toEqual([-8.62, 41.16]);
    expect(first.properties.nome).toBe("Escola");
  });

  it("rejects CSV without coordinate columns and invalid GeoJSON", () => {
    expect(() => csvTextToNdjson("a;b\n1;2\n")).toThrow(/lon\/lat/);
    expect(() => geoJsonTextToNdjson("{nope")).toThrow(/JSON/);
    expect(() => convertImportText("{}", "x.geojson")).toThrow(/GeoJSON/);
  });
});
