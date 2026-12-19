import { describe, expect, it } from "vitest";
import { tenantBrandingDefaults, tenantBrandingFontKeys } from "@civitas/contracts";
import { brandingStyle } from "./branding.ts";

describe("branding style", () => {
  it("maps tokens to the four allowed custom properties", () => {
    const style = brandingStyle({
      accentColor: "#35506b", surfaceTint: "#eef2f6", fontKey: "source-serif",
      hasLogo: false, logoAlt: null, logoVersion: 0,
    }) as Record<string, string>;
    expect(style).toEqual({
      "--brand-accent": "#35506b",
      "--brand-surface": "#eef2f6",
      "--brand-accent-ink": "#ffffff",
      "--brand-font": "var(--font-brand-source-serif)",
    });
  });

  it("maps every supported font key to a loaded family variable", () => {
    for (const fontKey of tenantBrandingFontKeys) {
      const style = brandingStyle({ ...tenantBrandingDefaults, fontKey }) as Record<string, string>;
      expect(style["--brand-font"]).toBe(`var(--font-brand-${fontKey})`);
    }
  });

  it("uses dark ink on a light accent", () => {
    const style = brandingStyle({
      accentColor: "#ffd400", surfaceTint: "#ffffff", fontKey: "hyperlegible",
      hasLogo: false, logoAlt: null, logoVersion: 0,
    }) as Record<string, string>;
    expect(style["--brand-accent-ink"]).toBe("#1a1713");
  });
});
