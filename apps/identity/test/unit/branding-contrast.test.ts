import { describe, expect, it } from "vitest";
import {
  assertBrandingContrast,
  BrandingContrastError,
  contrastRatio,
  nearestPassingShade,
  readableInk,
  relativeLuminance,
} from "../../src/branding-contrast.ts";

describe("branding contrast", () => {
  it("computes WCAG luminance and ratios for known pairs", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#7a2530", "#ffffff")).toBeGreaterThan(7);
  });

  it("picks the readable ink for a background", () => {
    expect(readableInk("#7a2530")).toBe("#ffffff");
    expect(readableInk("#f6f1e6")).toBe("#1a1713");
  });

  it("finds a passing shade when the requested one fails", () => {
    const shade = nearestPassingShade("#ffd400", "#ffffff", 4.5);
    expect(contrastRatio(shade, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("accepts the default pair", () => {
    expect(() => assertBrandingContrast({ accentColor: "#7a2530", surfaceTint: "#f6f1e6" })).not.toThrow();
  });

  it("rejects an accent unreadable against white and reports the ratio", () => {
    try {
      assertBrandingContrast({ accentColor: "#ffd400", surfaceTint: "#f6f1e6" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(BrandingContrastError);
      const details = (error as BrandingContrastError).details;
      expect(details.ratio).toBeLessThan(4.5);
      expect(details.suggested).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("rejects an accent that disappears into the surface tint", () => {
    expect(() => assertBrandingContrast({ accentColor: "#f4eee2", surfaceTint: "#f6f1e6" })).toThrow(
      BrandingContrastError,
    );
  });
});
