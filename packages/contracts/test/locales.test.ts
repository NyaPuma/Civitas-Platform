import { describe, expect, it } from "vitest";
import { isRtlLocale, localeMetadata, SUPPORTED_LOCALES } from "../src/locales.ts";

describe("supported locales", () => {
  it("contains exactly the agreed 53 locales", () => {
    expect(SUPPORTED_LOCALES).toHaveLength(53);
    expect(new Set(SUPPORTED_LOCALES.map((l) => l.code)).size).toBe(53);
  });

  it("marks Arabic, Persian and Hebrew as RTL and everything else LTR", () => {
    expect(SUPPORTED_LOCALES.filter((l) => l.dir === "rtl").map((l) => l.code))
      .toEqual(["ar-AE", "fa-IR", "he-IL"]);
    expect(isRtlLocale("ar-AE")).toBe(true);
    expect(isRtlLocale("pt-PT")).toBe(false);
  });

  it("carries native names and an Intl tag per locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(locale.nativeName.length).toBeGreaterThan(0);
      expect(() => new Intl.DateTimeFormat(locale.intlTag)).not.toThrow();
    }
    expect(localeMetadata("pt-PT").nativeName).toBe("Português");
  });
});
