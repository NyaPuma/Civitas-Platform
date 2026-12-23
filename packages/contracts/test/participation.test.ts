import { describe, expect, it } from "vitest";
import {
  BUDGET_CYCLE_STATUSES,
  allocateBudget,
  nextCycleStatus,
  publicBudgetCycleSchema,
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

describe("public participation projection", () => {
  const cycle = {
    id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    name: "OP 2027",
    description: "Orçamento participativo",
    year: 2027,
    budgetCents: 10_000_000,
    submissionOpensAt: "2027-01-01T00:00:00.000Z",
    submissionClosesAt: "2027-02-01T00:00:00.000Z",
    votingOpensAt: "2027-03-01T00:00:00.000Z",
    votingClosesAt: "2027-03-31T00:00:00.000Z",
    status: "submission",
  };

  it("accepts a published cycle and drops fields that are not public", () => {
    const parsed = publicBudgetCycleSchema.parse({
      ...cycle,
      version: 3,
      createdBy: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
      internalNotes: "assessor only",
    });
    expect(parsed).toEqual(cycle);
  });

  it("never accepts a draft cycle as public", () => {
    expect(
      publicBudgetCycleSchema.safeParse({ ...cycle, status: "draft" }).success,
    ).toBe(false);
  });
});

describe("budget allocation", () => {
  const candidate = (
    proposalId: string,
    overrides: Partial<{
      reference: string;
      estimatedCostCents: number | null;
      votes: number;
      submittedAt: string;
    }> = {},
  ) => ({
    proposalId,
    reference: overrides.reference ?? `PB-2027-${proposalId}`,
    estimatedCostCents:
      overrides.estimatedCostCents !== undefined
        ? overrides.estimatedCostCents
        : 100,
    votes: overrides.votes ?? 0,
    submittedAt: overrides.submittedAt ?? "2027-01-01T00:00:00.000Z",
  });

  it("funds every proposal when the costs exactly consume the budget", () => {
    const result = allocateBudget(
      [
        candidate("p1", { votes: 3, estimatedCostCents: 400 }),
        candidate("p2", { votes: 2, estimatedCostCents: 600 }),
      ],
      1_000,
    );
    expect(result.totalCents).toBe(1_000);
    expect(result.selected.map((item) => item.proposalId)).toEqual(["p1", "p2"]);
    expect(result.unselected).toEqual([]);
    expect(result.ordered.map((item) => item.proposalId)).toEqual(["p1", "p2"]);
  });

  it("breaks vote ties by cost, then submission time, then reference", () => {
    const result = allocateBudget(
      [
        candidate("late-expensive", {
          votes: 5,
          estimatedCostCents: 300,
          submittedAt: "2027-01-03T00:00:00.000Z",
          reference: "PB-2027-3",
        }),
        candidate("same-time-later-reference", {
          votes: 5,
          estimatedCostCents: 100,
          submittedAt: "2027-01-02T00:00:00.000Z",
          reference: "PB-2027-2",
        }),
        candidate("same-time-earlier-reference", {
          votes: 5,
          estimatedCostCents: 100,
          submittedAt: "2027-01-02T00:00:00.000Z",
          reference: "PB-2027-1",
        }),
        candidate("earliest", {
          votes: 5,
          estimatedCostCents: 100,
          submittedAt: "2027-01-01T00:00:00.000Z",
          reference: "PB-2027-9",
        }),
        candidate("most-voted", {
          votes: 9,
          estimatedCostCents: 999,
          submittedAt: "2027-01-09T00:00:00.000Z",
          reference: "PB-2027-99",
        }),
      ],
      10_000,
    );
    expect(result.ordered.map((item) => item.proposalId)).toEqual([
      "most-voted",
      "earliest",
      "same-time-earlier-reference",
      "same-time-later-reference",
      "late-expensive",
    ]);
  });

  it("skips a proposal that does not fit and funds a cheaper later one", () => {
    const result = allocateBudget(
      [
        candidate("p1", { votes: 3, estimatedCostCents: 600 }),
        candidate("p2", { votes: 2, estimatedCostCents: 600 }),
        candidate("p3", { votes: 1, estimatedCostCents: 400 }),
      ],
      1_000,
    );
    expect(result.selected.map((item) => item.proposalId)).toEqual(["p1", "p3"]);
    expect(result.unselected.map((item) => item.proposalId)).toEqual(["p2"]);
    expect(result.totalCents).toBe(1_000);
    expect(result.totalCents).toBeLessThanOrEqual(1_000);
  });

  it("never selects a proposal without a cost and never exceeds the budget", () => {
    const result = allocateBudget(
      [
        candidate("no-cost", { votes: 10, estimatedCostCents: null }),
        candidate("too-big", { votes: 9, estimatedCostCents: 2_000 }),
        candidate("fits", { votes: 1, estimatedCostCents: 500 }),
      ],
      1_000,
    );
    expect(result.selected.map((item) => item.proposalId)).toEqual(["fits"]);
    expect(result.totalCents).toBe(500);
  });

  it("handles an empty list and leaves the input untouched", () => {
    expect(allocateBudget([], 1_000)).toEqual({
      selected: [],
      unselected: [],
      totalCents: 0,
      ordered: [],
    });
    const input = [
      candidate("b", { votes: 1 }),
      candidate("a", { votes: 2 }),
    ];
    allocateBudget(input, 1_000);
    expect(input.map((item) => item.proposalId)).toEqual(["b", "a"]);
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
