import type { CivicTone } from "./civic-status.ts";

/**
 * Mobility-local status tones. The shared `statusTone` map keys the bare
 * value `active` to critical (incidents), which is wrong for permits,
 * licences and works, so mobility states are mapped here in full.
 */
const MOBILITY_TONES: Record<string, CivicTone> = {
  // Parking permits and space licences.
  active: "success",
  expired: "neutral",
  revoked: "critical",
  // Public works.
  planned: "info",
  completed: "success",
  cancelled: "neutral",
  // Lighting assets.
  working: "success",
  faulty: "warning",
  out: "critical",
  maintenance: "info",
  // Accessibility barriers.
  reported: "warning",
  in_progress: "info",
  removed: "success",
};

export function mobilityTone(status: string): CivicTone {
  return MOBILITY_TONES[status.replaceAll("-", "_")] ?? "neutral";
}

/** Whole days from `today` until `date` (YYYY-MM-DD or ISO); negative if past. */
export function daysUntil(date: string, today: string): number {
  const to = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  const from = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(to) || Number.isNaN(from)) return 0;
  return Math.round((to - from) / 86_400_000);
}

/**
 * API date fields arrive either as YYYY-MM-DD or as full ISO datetimes
 * depending on the column type; parse both without producing Invalid Date.
 */
export function parseApiDate(value: string): Date {
  return new Date(value.includes("T") ? value : `${value}T00:00:00Z`);
}

export function isValidDateRange(from: string, to: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(from) &&
    /^\d{4}-\d{2}-\d{2}$/.test(to) &&
    Date.parse(`${to}T00:00:00Z`) >= Date.parse(`${from}T00:00:00Z`)
  );
}

/** Mirrors the geospatial service body limit for POST /gtfs/import. */
export const GTFS_MAX_BYTES = 52_000_000;

export type GtfsFileProblem = "empty" | "notZip" | "tooLarge";

/** Client-side preflight only; the service remains the authority. */
export function gtfsFileProblem(file: {
  name: string;
  size: number;
}): GtfsFileProblem | null {
  if (file.size === 0) return "empty";
  if (!file.name.toLowerCase().endsWith(".zip")) return "notZip";
  if (file.size > GTFS_MAX_BYTES) return "tooLarge";
  return null;
}
