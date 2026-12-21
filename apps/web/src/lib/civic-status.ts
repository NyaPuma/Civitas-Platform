export type CivicTone = "neutral" | "info" | "success" | "warning" | "critical";

// Exact API status values, keyed with underscores. Severity is a separate
// vocabulary and must not appear here as a state.
const TONES: Record<string, CivicTone> = {
  reported: "warning",
  active: "critical",
  resolved: "success",
  available: "success",
  assigned: "warning",
  out_of_service: "critical",
  queued: "info",
  processing: "info",
  completed: "success",
  failed: "critical",
  reviewed: "success",
  archived: "neutral",
};

export function statusTone(value: string): CivicTone {
  return TONES[value.replaceAll("-", "_")] ?? "neutral";
}
