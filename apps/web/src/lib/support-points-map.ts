import type { SupportPoint } from "@civitas/contracts";

export const SUPPORT_COLORS = {
  shelter: "#7a2530",
  meeting_point: "#35506b",
  health_facility: "#9e1b14",
  fire_station: "#b3540a",
  police_station: "#4a3b8a",
  other: "#6b6257",
} as const;

export function supportPointColor(kind: string): string {
  return (
    (SUPPORT_COLORS as Record<string, string | undefined>)[kind] ??
    SUPPORT_COLORS.other
  );
}

export interface SupportPointFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: { kind: string; name: string };
    geometry: { type: "Point"; coordinates: [number, number] };
  }>;
}

export function supportPointsToFeatureCollection(
  supportPoints: SupportPoint[],
): SupportPointFeatureCollection {
  return {
    type: "FeatureCollection",
    features: supportPoints.map((point) => ({
      type: "Feature",
      properties: { kind: point.kind, name: point.name },
      geometry: { type: "Point", coordinates: [point.lon, point.lat] },
    })),
  };
}
