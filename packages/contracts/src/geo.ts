import { z } from "zod";

export const GEOMETRY_TYPES = [
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
] as const;
export type GeometryType = (typeof GEOMETRY_TYPES)[number];

export const LAYER_CATEGORIES = [
  "operational",
  "risk",
  "territorial",
  "reference",
] as const;
export type LayerCategory = (typeof LAYER_CATEGORIES)[number];

/** `minLon,minLat,maxLon,maxLat` */
export const bboxSchema = z
  .string()
  .max(160)
  .transform((value) => value.split(",").map(Number))
  .pipe(
    z
      .tuple([
        z.number().finite().min(-180).max(180),
        z.number().finite().min(-90).max(90),
        z.number().finite().min(-180).max(180),
        z.number().finite().min(-90).max(90),
      ])
      .refine(([minLon, , maxLon]) => minLon <= maxLon, {
        message: "minLon must be <= maxLon",
      })
      .refine(([, minLat, , maxLat]) => minLat <= maxLat, {
        message: "minLat must be <= maxLat",
      }),
  );
export type Bbox = z.infer<typeof bboxSchema>;

export const viewportQuerySchema = z.object({
  bbox: bboxSchema,
  zoom: z.coerce.number().int().min(0).max(22).default(12),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});
export type ViewportQuery = z.infer<typeof viewportQuerySchema>;

export const layerBboxSchema = z.object({
  xmin: z.number(),
  ymin: z.number(),
  xmax: z.number(),
  ymax: z.number(),
});

export const layerSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  category: z.enum(LAYER_CATEGORIES),
  description: z.string().nullable(),
  geometryType: z.string().nullable(),
  featureCount: z.number().int().nonnegative(),
  bbox: layerBboxSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Layer = z.infer<typeof layerSchema>;

export const listLayersResponseSchema = z.object({
  items: z.array(layerSchema),
});
export type ListLayersResponse = z.infer<typeof listLayersResponseSchema>;

export const createLayerRequestSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(63)
    .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
  name: z.string().trim().min(2).max(120),
  category: z.enum(LAYER_CATEGORIES).default("operational"),
  description: z.string().trim().max(2000).optional(),
});
export type CreateLayerRequest = z.infer<typeof createLayerRequestSchema>;

export const geoJsonGeometrySchema = z.object({
  type: z.enum(GEOMETRY_TYPES),
  coordinates: z.array(z.unknown()),
});
export type GeoJsonGeometry = z.infer<typeof geoJsonGeometrySchema>;

export const geoJsonFeatureSchema = z.object({
  type: z.literal("Feature"),
  id: z.union([z.string().max(200), z.number()]).optional(),
  geometry: geoJsonGeometrySchema,
  properties: z.record(z.string(), z.unknown()).nullish(),
});
export type GeoJsonFeature = z.infer<typeof geoJsonFeatureSchema>;

const COORDINATE_DEPTH: Record<GeometryType, number> = {
  Point: 0,
  MultiPoint: 1,
  LineString: 1,
  MultiLineString: 2,
  Polygon: 2,
  MultiPolygon: 3,
};

function positionsValid(coordinates: unknown, depth: number): boolean {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return false;
  if (depth === 0) {
    if (coordinates.length < 2 || coordinates.length > 3) return false;
    const [lon, lat] = coordinates;
    return (
      typeof lon === "number" &&
      typeof lat === "number" &&
      Number.isFinite(lon) &&
      Number.isFinite(lat) &&
      lon >= -180 &&
      lon <= 180 &&
      lat >= -90 &&
      lat <= 90
    );
  }
  return coordinates.every((child) => positionsValid(child, depth - 1));
}

/** Bounds-checked coordinate validation before the geometry reaches PostGIS. */
export function coordinatesValid(
  type: GeometryType,
  coordinates: unknown,
): boolean {
  return positionsValid(coordinates, COORDINATE_DEPTH[type]);
}

export const importJobStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
]);
export type ImportJobStatus = z.infer<typeof importJobStatusSchema>;

export const importJobSchema = z.object({
  id: z.string().uuid(),
  layerId: z.string().uuid(),
  status: importJobStatusSchema,
  sourceName: z.string(),
  bytes: z.number().int().nonnegative(),
  totalFeatures: z.number().int().nonnegative().nullable(),
  importedFeatures: z.number().int().nonnegative(),
  rejectedFeatures: z.number().int().nonnegative(),
  errorSummary: z.string().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
});
export type ImportJob = z.infer<typeof importJobSchema>;
