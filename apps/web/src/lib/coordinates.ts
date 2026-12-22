/** What a coordinate field edit should do to the selected point. */
export type PointEdit =
  | { action: "ignore" }
  | { action: "clear" }
  | { action: "set"; lon: number; lat: number };

function parseCoordinate(
  value: string,
  min: number,
  max: number,
): number | null {
  const parsed = Number(value);
  return value.trim() !== "" &&
    Number.isFinite(parsed) &&
    parsed >= min &&
    parsed <= max
    ? parsed
    : null;
}

/**
 * Decides what a keystroke in one of the two coordinate fields commits. A
 * point needs both fields, so a half-typed value (an empty field, a lone
 * minus sign, an out-of-range number) is ignored and never wipes the sibling
 * field. Both empty clears; the explicit Clear button clears directly.
 */
export function pointEdit(lonText: string, latText: string): PointEdit {
  if (lonText.trim() === "" && latText.trim() === "") {
    return { action: "clear" };
  }
  const lon = parseCoordinate(lonText, -180, 180);
  const lat = parseCoordinate(latText, -90, 90);
  if (lon === null || lat === null) return { action: "ignore" };
  return { action: "set", lon, lat };
}

/** Field texts for a selected point; null empties both (explicit clear). */
export function coordinateFields(value: {
  lon: number;
  lat: number;
} | null): { lon: string; lat: string } {
  return {
    lon: value ? String(value.lon) : "",
    lat: value ? String(value.lat) : "",
  };
}
