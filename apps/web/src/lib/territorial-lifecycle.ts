import type {
  TerritorialAnalysisStatus,
  TerritorialAssessmentSummary,
} from "@civitas/contracts";

export const ANALYSIS_POLL_INTERVAL_MS = 5_000;

export function analysisPhaseLabel(status: TerritorialAnalysisStatus): string {
  switch (status) {
    case "queued":
      return "Queued for analysis";
    case "processing":
      return "Analysis in progress";
    case "completed":
      return "Analysis complete";
    case "failed":
      return "Analysis failed";
  }
}

/** True while any visible assessment still needs worker progress. */
export function hasPendingAnalysis(
  items: readonly TerritorialAssessmentSummary[],
  selected: TerritorialAssessmentSummary | null,
): boolean {
  const all = selected ? [...items, selected] : items;
  return all.some(
    (item) =>
      item.analysisStatus === "queued" || item.analysisStatus === "processing",
  );
}
