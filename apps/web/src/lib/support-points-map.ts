import type { SupportPoint } from "@civitas/contracts";
import { MAP_COLORS } from "./palette.ts";

/** Kinds identify a place, not a severity, so they stay on brand roles. */
export const SUPPORT_COLORS = {
  shelter: MAP_COLORS.operational,
  meeting_point: MAP_COLORS.territorial,
  health_facility: MAP_COLORS.operational,
  fire_station: MAP_COLORS.risk,
  police_station: MAP_COLORS.territorial,
  other: MAP_COLORS.reference,
} as const;

export function supportPointColor(kind: string): string {
  return (
    (SUPPORT_COLORS as Record<string, string | undefined>)[kind] ??
    SUPPORT_COLORS.other
  );
}

const KIND_LABEL_KEYS: Record<string, string> = {
  shelter: "supportPoints.kinds.shelter",
  meeting_point: "supportPoints.kinds.meetingPoint",
  health_facility: "supportPoints.kinds.healthFacility",
  fire_station: "supportPoints.kinds.fireStation",
  police_station: "supportPoints.kinds.policeStation",
  other: "supportPoints.kinds.other",
};

/** Catalog key for a support-point kind, falling back to the generic label. */
export function supportPointKindKey(kind: string): string {
  return KIND_LABEL_KEYS[kind] ?? KIND_LABEL_KEYS.other!;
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
