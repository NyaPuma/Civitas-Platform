import type { IncidentStatus } from "@civitas/contracts";

export interface SlaDeadline {
  status: IncidentStatus;
  slaDueAt: string | null;
}

/** Client-side presentation only; the API remains the source of the deadline. */
export function isSlaOverdue(
  value: SlaDeadline,
  now: Date = new Date(),
): boolean {
  if (value.status !== "reported" || value.slaDueAt === null) return false;
  const due = new Date(value.slaDueAt).getTime();
  return Number.isFinite(due) && due < now.getTime();
}

/** Accept one unambiguous code from Next.js search params. */
export function trackingCodeFromQuery(
  value: string | string[] | undefined,
): string {
  return typeof value === "string" ? value.trim() : "";
}
