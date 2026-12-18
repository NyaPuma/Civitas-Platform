import { describe, expect, it } from "vitest";
import type { TerritorialAssessmentSummary } from "@civitas/contracts";
import {
  analysisPhaseLabel,
  hasPendingAnalysis,
} from "./territorial-lifecycle.ts";

function summary(
  analysisStatus: TerritorialAssessmentSummary["analysisStatus"],
): TerritorialAssessmentSummary {
  return {
    id: crypto.randomUUID(),
    reference: "TA-2026-ABCDEF12",
    title: "Site",
    analysisStatus,
    analysisError: null,
    status: analysisStatus === "completed" ? "completed" : null,
    areaM2: null,
    areaHa: null,
    layerIntersectionCount: null,
    riskIntersectionCount: null,
    version: 1,
    createdAt: "2026-12-18T00:00:00.000Z",
    updatedAt: "2026-12-18T00:00:00.000Z",
  };
}

describe("territorial lifecycle helpers", () => {
  it("labels each analysis phase", () => {
    expect(analysisPhaseLabel("queued")).toBe("Queued for analysis");
    expect(analysisPhaseLabel("processing")).toBe("Analysis in progress");
    expect(analysisPhaseLabel("completed")).toBe("Analysis complete");
    expect(analysisPhaseLabel("failed")).toBe("Analysis failed");
  });

  it("polls only while something is queued or processing", () => {
    expect(hasPendingAnalysis([summary("queued")], null)).toBe(true);
    expect(hasPendingAnalysis([summary("processing")], null)).toBe(true);
    expect(hasPendingAnalysis([summary("completed")], null)).toBe(false);
    expect(hasPendingAnalysis([summary("failed")], null)).toBe(false);
    expect(
      hasPendingAnalysis([summary("completed")], summary("processing")),
    ).toBe(true);
    expect(hasPendingAnalysis([], null)).toBe(false);
  });
});
