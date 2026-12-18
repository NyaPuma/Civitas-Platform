import { describe, expect, it } from "vitest";
import {
  isValidTile,
  simplifyTolerance,
} from "../../src/geo.ts";

describe("zoom-dependent simplification", () => {
  it("keeps full detail at high zoom and simplifies at low zoom", () => {
    expect(simplifyTolerance(17, 41)).toBe(0);
    const low = simplifyTolerance(6, 41);
    const high = simplifyTolerance(12, 41);
    expect(low).toBeGreaterThan(high);
    expect(high).toBeGreaterThan(0);
  });

  it("clamps to a bounded tolerance", () => {
    expect(simplifyTolerance(0, 0)).toBeLessThanOrEqual(0.5);
    expect(simplifyTolerance(0, 0)).toBeGreaterThanOrEqual(0.00001);
    expect(simplifyTolerance(10, 89)).toBeGreaterThan(0);
  });
});

describe("tile validation", () => {
  it("accepts only coordinates inside the zoom grid", () => {
    expect(isValidTile(0, 0, 0)).toBe(true);
    expect(isValidTile(12, 2048, 1400)).toBe(true);
    expect(isValidTile(12, 4096, 1400)).toBe(false);
    expect(isValidTile(23, 0, 0)).toBe(false);
    expect(isValidTile(1.5, 0, 0)).toBe(false);
    expect(isValidTile(-1, 0, 0)).toBe(false);
  });
});

