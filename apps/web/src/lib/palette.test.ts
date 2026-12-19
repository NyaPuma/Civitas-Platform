import { describe, expect, it } from "vitest";
import { MAP_COLORS, SEVERITY_COLORS } from "./palette.ts";
import { supportPointColor } from "./support-points-map.ts";

describe("palette", () => {
  it("keeps brand and severity palettes separate", () => {
    expect(MAP_COLORS.operational).toBe("#7a2530");
    expect(Object.values(SEVERITY_COLORS)).not.toContain(
      MAP_COLORS.operational,
    );
  });

  it("maps every support point kind to a palette entry", () => {
    expect(supportPointColor("shelter")).toBe(MAP_COLORS.operational);
    expect(supportPointColor("unknown")).toBe(MAP_COLORS.reference);
  });

  it("exposes the documented severity roles", () => {
    expect(Object.keys(SEVERITY_COLORS).sort()).toEqual([
      "critical",
      "danger",
      "high",
      "info",
      "low",
      "medium",
      "warning",
    ]);
  });

  it("keeps support point kinds on brand roles, never severity", () => {
    const brandRoles = [
      MAP_COLORS.operational,
      MAP_COLORS.risk,
      MAP_COLORS.territorial,
      MAP_COLORS.reference,
    ];
    for (const kind of [
      "shelter",
      "meeting_point",
      "health_facility",
      "fire_station",
      "police_station",
      "other",
    ]) {
      expect(brandRoles).toContain(supportPointColor(kind));
    }
  });
});
