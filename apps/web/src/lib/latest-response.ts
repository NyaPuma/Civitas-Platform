/**
 * Sequence guard for overlapping reads: a response may update state only when
 * it belongs to the most recently started request. Older responses that land
 * late are dropped instead of overwriting a newer projection.
 */
export function isLatestResponse(
  requestId: number,
  latestRequestId: number,
): boolean {
  return requestId === latestRequestId;
}
