import { describe, expect, it } from "vitest";
import { contrastRatio } from "@civitas/contracts";
import { assertBrandingContrast, BrandingContrastError } from "../../src/branding-contrast.ts";

describe("branding contrast assertion", () => {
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
      expect(details.minimum).toBe(4.5);
      expect(details.surface).toBe("#ffffff");
      expect(details.suggested).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastRatio(details.suggested, details.surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("rejects an accent that disappears into the surface tint", () => {
    expect(() => assertBrandingContrast({ accentColor: "#f4eee2", surfaceTint: "#f6f1e6" })).toThrow(
      BrandingContrastError,
    );
  });
});
