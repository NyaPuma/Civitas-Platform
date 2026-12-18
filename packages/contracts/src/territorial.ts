import { z } from "zod";
import {
  LAYER_CATEGORIES,
  coordinatesValid,
  geoJsonGeometrySchema,
} from "./geo.ts";
import { RISK_CATEGORIES, RISK_LEVELS } from "./risks.ts";

export const TERRITORIAL_ASSESSMENT_STATUSES = [
  "completed",
  "reviewed",
  "archived",
] as const;
export type TerritorialAssessmentStatus =
  (typeof TERRITORIAL_ASSESSMENT_STATUSES)[number];

export const TERRITORIAL_MAX_VERTICES = 2000;
export const TERRITORIAL_ANALYSIS_VERSION = 1;

function countPositions(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  if (value.length >= 2 && typeof value[0] === "number") return 1;
  let total = 0;
  for (const child of value) total += countPositions(child);
  return total;
}

/** Input geometry for an assessment: a bounded, well-formed areal polygon. */
export const territorialPolygonSchema = geoJsonGeometrySchema.superRefine(
  (geometry, ctx) => {
    if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") {
      ctx.addIssue({
        code: "custom",
        path: ["type"],
        message: "Territorial assessments require a Polygon or MultiPolygon",
      });
      return;
    }
    if (!coordinatesValid(geometry.type, geometry.coordinates)) {
      ctx.addIssue({
        code: "custom",
        path: ["coordinates"],
        message: "Coordinates are out of range or malformed",
      });
      return;
    }
    if (countPositions(geometry.coordinates) > TERRITORIAL_MAX_VERTICES) {
      ctx.addIssue({
        code: "custom",
        path: ["coordinates"],
        message: `Polygon exceeds ${TERRITORIAL_MAX_VERTICES} vertices`,
      });
    }
  },
);
export type TerritorialPolygon = z.infer<typeof territorialPolygonSchema>;

export const createTerritorialAssessmentRequestSchema = z.object({
  title: z.string().trim().min(3).max(160),
  notes: z.string().trim().max(5000).optional(),
  geometry: territorialPolygonSchema,
});
export type CreateTerritorialAssessmentRequest = z.infer<
  typeof createTerritorialAssessmentRequestSchema
>;

export const updateTerritorialAssessmentRequestSchema = z
  .object({
    status: z.enum(["reviewed", "archived"]).optional(),
    notes: z.string().trim().max(5000).optional(),
    expectedVersion: z.number().int().positive(),
  })
  .refine((value) => value.status !== undefined || value.notes !== undefined, {
    message: "Supply a status or notes change",
  });
export type UpdateTerritorialAssessmentRequest = z.infer<
  typeof updateTerritorialAssessmentRequestSchema
>;

export const territorialLayerIntersectionSchema = z.object({
  layerId: z.string().uuid(),
  layerSlug: z.string(),
  layerName: z.string(),
  layerCategory: z.enum(LAYER_CATEGORIES),
  featureId: z.string().uuid(),
  label: z.string().nullable(),
  areaM2: z.number().nonnegative(),
  percent: z.number().min(0).max(100),
});
export type TerritorialLayerIntersection = z.infer<
  typeof territorialLayerIntersectionSchema
>;

export const territorialRiskIntersectionSchema = z.object({
  riskId: z.string().uuid(),
  name: z.string(),
  category: z.enum(RISK_CATEGORIES),
  riskLevel: z.enum(RISK_LEVELS),
  areaM2: z.number().nonnegative(),
  percent: z.number().min(0).max(100),
});
export type TerritorialRiskIntersection = z.infer<
  typeof territorialRiskIntersectionSchema
>;

/** Point-in-time snapshot of the spatial analysis; bump with the version. */
export const territorialAnalysisSchema = z.object({
  analysisVersion: z.literal(TERRITORIAL_ANALYSIS_VERSION),
  layerIntersections: z.array(territorialLayerIntersectionSchema),
  riskIntersections: z.array(territorialRiskIntersectionSchema),
});
export type TerritorialAnalysis = z.infer<typeof territorialAnalysisSchema>;

export const territorialCentroidSchema = z.object({
  /** EPSG:3763 easting in metres */
  easting: z.number(),
  /** EPSG:3763 northing in metres */
  northing: z.number(),
  lon: z.number(),
  lat: z.number(),
});
export type TerritorialCentroid = z.infer<typeof territorialCentroidSchema>;

export const territorialAssessmentSummarySchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  title: z.string(),
  status: z.enum(TERRITORIAL_ASSESSMENT_STATUSES),
  areaM2: z.number().nonnegative(),
  areaHa: z.number().nonnegative(),
  layerIntersectionCount: z.number().int().nonnegative(),
  riskIntersectionCount: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TerritorialAssessmentSummary = z.infer<
  typeof territorialAssessmentSummarySchema
>;

export const territorialAssessmentSchema =
  territorialAssessmentSummarySchema.extend({
    notes: z.string().nullable(),
    centroid: territorialCentroidSchema,
    geometry: geoJsonGeometrySchema,
    analysis: territorialAnalysisSchema,
  });
export type TerritorialAssessment = z.infer<typeof territorialAssessmentSchema>;

export const listTerritorialAssessmentsResponseSchema = z.object({
  items: z.array(territorialAssessmentSummarySchema),
});
export type ListTerritorialAssessmentsResponse = z.infer<
  typeof listTerritorialAssessmentsResponseSchema
>;
