/**
 * Zoom-dependent simplification tolerance in degrees. Approximates two screen
 * pixels at the given Web-Mercator zoom, clamped so low zooms stay cheap and
 * high zooms keep full detail.
 */
export function simplifyTolerance(zoom: number, latitude: number): number {
  if (zoom >= 16) return 0;
  const clampedLat = Math.max(-85, Math.min(85, latitude));
  const metersPerPixel =
    (156_543.03392 * Math.cos((clampedLat * Math.PI) / 180)) / 2 ** zoom;
  const degrees = (metersPerPixel * 2) / 111_320;
  return Math.min(0.5, Math.max(0.00001, degrees));
}

export function isValidTile(z: number, x: number, y: number): boolean {
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) {
    return false;
  }
  if (z < 0 || z > 22) return false;
  const max = 2 ** z - 1;
  return x >= 0 && x <= max && y >= 0 && y <= max;
}
