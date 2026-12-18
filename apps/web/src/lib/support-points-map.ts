import type { SupportPoint } from "@civitas/contracts";

export const SUPPORT_COLORS = {
  shelter: "#1d6b4f",
  meeting_point: "#2f5d8a",
  health_facility: "#a4262c",
  fire_station: "#9a4a12",
  police_station: "#4a3b8a",
  other: "#5b6b61",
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
