import { describe, expect, it } from "vitest";
import { riskLevelFor } from "../src/risks.ts";

describe("risk level", () => {
  it("maps the score to a level deterministically", () => {
    expect(riskLevelFor(1, 1, 1)).toBe("low");
    expect(riskLevelFor(2, 2, 3)).toBe("medium");
    expect(riskLevelFor(4, 3, 3)).toBe("high");
    expect(riskLevelFor(5, 5, 5)).toBe("critical");
  });

  it("grows monotonically with each factor", () => {
    const levelOrder = ["low", "medium", "high", "critical"] as const;
    let previous = -1;
    for (let factor = 1; factor <= 5; factor += 1) {
      const level = riskLevelFor(factor, factor, factor);
      const index = levelOrder.indexOf(level);
      expect(index).toBeGreaterThanOrEqual(previous);
      previous = index;
    }
  });
});
