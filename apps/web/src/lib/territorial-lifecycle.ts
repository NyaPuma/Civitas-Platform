import type { TerritorialAssessmentSummary } from "@civitas/contracts";

export const ANALYSIS_POLL_INTERVAL_MS = 5_000;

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
