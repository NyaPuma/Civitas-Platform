import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  evaluateBrandingContrast,
  nearestPassingShade,
  readableInk,
} from "../src/contrast.ts";

describe("branding contrast evaluation", () => {
  it("computes WCAG luminance and ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(readableInk("#7a2530")).toBe("#ffffff");
    expect(readableInk("#f6f1e6")).toBe("#1a1713");
  });

  it("evaluates every pair the server checks", () => {
    const result = evaluateBrandingContrast({ accentColor: "#7a2530", surfaceTint: "#f6f1e6" });
    expect(result.passes).toBe(true);
    expect(result.pairs.map((pair) => pair.id)).toEqual([
      "accentOnWhite",
      "inkOnSurface",
      "accentOnSurface",
    ]);
    expect(result.pairs.map((pair) => pair.minimum)).toEqual([4.5, 4.5, 3]);
  });

  it("reports each failing pair with a suggested shade", () => {
    const result = evaluateBrandingContrast({ accentColor: "#ffd400", surfaceTint: "#f6f1e6" });
    expect(result.passes).toBe(false);
    const accent = result.pairs.find((pair) => pair.id === "accentOnWhite")!;
    expect(accent.passes).toBe(false);
    expect(accent.ratio).toBeLessThan(4.5);
    expect(accent.suggested).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(accent.suggested, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("never returns a suggestion that still fails when one is reachable", () => {
    const suggested = nearestPassingShade("#ffd400", "#ffffff", 4.5);
    expect(contrastRatio(suggested, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});
