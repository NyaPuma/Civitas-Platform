import { describe, expect, it } from "vitest";
import {
  BUDGET_CYCLE_STATUSES,
  nextCycleStatus,
  validateCycleWindow,
} from "../src/participation.ts";
import { PARTICIPATION_PERMISSIONS, permissionsForRole } from "../src/roles.ts";

describe("participation cycles", () => {
  it("only allows the documented cycle transitions", () => {
    expect(nextCycleStatus("draft", "publish")).toBe("submission");
    expect(nextCycleStatus("submission", "close_submission")).toBe("review");
    expect(nextCycleStatus("review", "open_voting")).toBe("voting");
    expect(nextCycleStatus("voting", "close_voting")).toBe("closed");
    expect(nextCycleStatus("closed", "publish_results")).toBe("published");
    expect(() => nextCycleStatus("draft", "open_voting")).toThrow();
  });

  it("cancels only a pre-voting cycle", () => {
    expect(nextCycleStatus("draft", "cancel")).toBe("closed");
    expect(nextCycleStatus("submission", "cancel")).toBe("closed");
    expect(nextCycleStatus("review", "cancel")).toBe("closed");
    expect(() => nextCycleStatus("voting", "cancel")).toThrow();
    expect(() => nextCycleStatus("published", "publish_results")).toThrow();
    expect(BUDGET_CYCLE_STATUSES).toContain("published");
  });

  it("rejects inconsistent windows and budgets", () => {
    const errors = validateCycleWindow({
      budgetCents: 100,
      minProposalCents: 200,
      maxProposalCents: 300,
      submissionOpensAt: "2026-01-10",
      submissionClosesAt: "2026-01-01",
      reviewClosesAt: "2026-01-15",
      votingOpensAt: "2026-01-12",
      votingClosesAt: "2026-01-20",
    });
    expect(errors.length).toBeGreaterThanOrEqual(3);
  });

  it("accepts an ordered window within the budget", () => {
    expect(
      validateCycleWindow({
        budgetCents: 1_000_000,
        minProposalCents: 10_000,
        maxProposalCents: 100_000,
        submissionOpensAt: "2026-01-01T00:00:00.000Z",
        submissionClosesAt: "2026-02-01T00:00:00.000Z",
        reviewClosesAt: "2026-02-15T00:00:00.000Z",
        votingOpensAt: "2026-03-01T00:00:00.000Z",
        votingClosesAt: "2026-03-31T00:00:00.000Z",
      }),
    ).toEqual([]);
  });
});

describe("participation permissions", () => {
  it("grants the five permissions by role", () => {
    const admin = permissionsForRole("tenant_admin");
    const operator = permissionsForRole("operator");
    const viewer = permissionsForRole("viewer");
    expect(PARTICIPATION_PERMISSIONS).toHaveLength(5);
    for (const permission of PARTICIPATION_PERMISSIONS) {
      expect(admin).toContain(permission);
    }
    expect(operator).toContain("participation:read");
    expect(operator).toContain("participation:review");
    expect(operator).not.toContain("participation:manage");
    expect(operator).not.toContain("participation:publish");
    expect(operator).not.toContain("assembly:manage");
    expect(viewer).toContain("participation:read");
    expect(viewer).not.toContain("participation:review");
  });
});
