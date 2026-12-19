import { describe, expect, it } from "vitest";
import { tenantBrandingDefaults, tenantBrandingFontKeys } from "@civitas/contracts";
import { brandingStyle, contrastRows } from "./branding.ts";
import { previewStyle } from "../components/branding-preview.tsx";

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

describe("contrast rows", () => {
  it("formats every pair with its measured ratio and outcome", () => {
    const rows = contrastRows({ accentColor: "#ffd400", surfaceTint: "#f6f1e6" });
    const accent = rows.find((row) => row.id === "accentOnWhite")!;
    expect(accent.passes).toBe(false);
    expect(accent.ratio).toMatch(/^\d+\.\d{2}:1$/);
    expect(accent.message).toMatch(/needs 4\.5:1/);
    expect(rows.find((row) => row.id === "inkOnSurface")!.passes).toBe(true);
  });

  it("returns an invalid row instead of computing on bad input", () => {
    const rows = contrastRows({ accentColor: "#ff", surfaceTint: "#f6f1e6" });
    expect(rows.every((row) => row.id === "invalid")).toBe(true);
  });

  it("normalises input to lowercase before measuring", () => {
    const lower = contrastRows({ accentColor: "#ffd400", surfaceTint: "#f6f1e6" });
    const upper = contrastRows({ accentColor: "#FFD400", surfaceTint: "#F6F1E6" });
    expect(upper.map((row) => [row.id, row.ratio, row.passes])).toEqual(
      lower.map((row) => [row.id, row.ratio, row.passes]),
    );
  });

  it("decides pass/fail on the unrounded ratio while the display rounds", () => {
    const accent = contrastRows({
      accentColor: "#006ffb",
      surfaceTint: "#f6f1e6",
    }).find((row) => row.id === "accentOnWhite")!;
    expect(accent.ratio).toBe("4.50:1");
    expect(accent.passes).toBe(false);
  });

  it("suggests the field that owns the failing pair", () => {
    const row = contrastRows({
      accentColor: "#7a2530",
      surfaceTint: "#3a3a3a",
    }).find((candidate) => candidate.id === "inkOnSurface")!;
    expect(row.passes).toBe(false);
    expect(row.target).toBe("surfaceTint");
    const fixed = contrastRows({
      accentColor: "#7a2530",
      surfaceTint: row.suggested!,
    }).find((candidate) => candidate.id === "inkOnSurface")!;
    expect(fixed.passes).toBe(true);
  });
});

describe("preview style", () => {
  it("redeclares the resolved aliases from draft values, not only the brand vars", () => {
    const style = previewStyle({ accentColor: "#35506b", surfaceTint: "#eef2f6", fontKey: "source-serif" }) as Record<string, string>;
    expect(style["--accent"]).toBe("#35506b");
    expect(style["--bg"]).toBe("#eef2f6");
    expect(style["--accent-ink"]).toBe("#ffffff");
    expect(style["--font-ui"]).toBe("var(--font-brand-source-serif)");
    expect(style["--brand-accent"]).toBe("#35506b");
  });

  it("derives the remaining aliases from the same draft", () => {
    const style = previewStyle({ accentColor: "#35506b", surfaceTint: "#eef2f6", fontKey: "source-serif" }) as Record<string, string>;
    expect(style["--brand-surface"]).toBe("#eef2f6");
    expect(style["--brand-accent-ink"]).toBe("#ffffff");
    expect(style["--brand-font"]).toBe("var(--font-brand-source-serif)");
    expect(style["--accent-hover"]).toBe("color-mix(in srgb, #35506b 82%, #000000)");
    expect(style["--row-alt"]).toBe("color-mix(in srgb, #eef2f6 55%, #ffffff)");
    expect(style["--font-display"]).toBe("var(--font-brand-source-serif)");
  });

  it("falls back to the default palette while a draft colour is invalid", () => {
    const style = previewStyle({ accentColor: "#35", surfaceTint: "", fontKey: "plex-sans" }) as Record<string, string>;
    expect(style["--accent"]).toBe(tenantBrandingDefaults.accentColor);
    expect(style["--bg"]).toBe(tenantBrandingDefaults.surfaceTint);
  });
});
