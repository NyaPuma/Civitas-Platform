import { describe, expect, it } from "vitest";
import {
  formatArea,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
} from "./format.ts";

describe("format helpers", () => {
  it("formats a date in the given locale", () => {
    const result = formatDate("pt-PT", new Date("2026-12-18T13:17:00Z"));
    expect(result).toContain("18");
    // CLDR pt-PT short month is numeric ("18/12/2026"); other ICU builds
    // spell it out ("18 de dez. de 2026").
    expect(result.toLowerCase()).toMatch(/dez|12/);
  });

  it("formats numbers with the locale decimal separator", () => {
    expect(formatNumber("de-DE", 1234.5)).toContain(",");
    expect(formatNumber("de-DE", 1234.5)).not.toContain(".5");
  });

  it("formats cents as a locale-aware euro amount", () => {
    expect(formatCurrency("en-GB", 10_000_000)).toContain("100,000.00");
    expect(formatCurrency("pt-PT", 10_000_000)).toContain("100");
    expect(formatCurrency("pt-PT", 10_000_000)).not.toBe(
      formatCurrency("en-GB", 10_000_000),
    );
  });

  it("formats areas in square metres", () => {
    expect(formatArea("en-GB", 9999.99)).toBe("9,999.99 m²");
  });

  it("formats a share as a two-decimal percentage", () => {
    expect(formatPercent("en-GB", 50)).toBe("50.00%");
    expect(formatPercent("pt-PT", 12.345)).toBe("12,35%");
  });

  it("formats a timestamp in the requested time zone, not the system one", () => {
    const previous = process.env.TZ;
    process.env.TZ = "Asia/Tokyo";
    try {
      const instant = new Date("2026-12-18T13:17:00Z");
      expect(formatDateTime("en-GB", instant, "UTC")).toBe(
        "18 Dec 2026, 13:17",
      );
      expect(formatDate("en-GB", instant, "UTC")).toBe("18 Dec 2026");
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});
