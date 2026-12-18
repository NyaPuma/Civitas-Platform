import { z } from "zod";
import {
  LAYER_CATEGORIES,
  coordinatesValid,
  geoJsonGeometrySchema,
} from "./geo.ts";
import { RISK_CATEGORIES, RISK_LEVELS } from "./risks.ts";

/** Review lifecycle. Only meaningful once analysis has completed. */
export const TERRITORIAL_ASSESSMENT_STATUSES = [
  "completed",
  "reviewed",
  "archived",
] as const;
export type TerritorialAssessmentStatus =
  (typeof TERRITORIAL_ASSESSMENT_STATUSES)[number];

/** Analysis processing state, kept separate from the review lifecycle. */
export const TERRITORIAL_ANALYSIS_STATUSES = [
  "queued",
  "processing",
  "completed",
  "failed",
] as const;
export type TerritorialAnalysisStatus =
  (typeof TERRITORIAL_ANALYSIS_STATUSES)[number];

export const TERRITORIAL_MAX_VERTICES = 2000;
export const TERRITORIAL_ANALYSIS_VERSION = 1;
export const TERRITORIAL_LAYER_INTERSECTION_LIMIT = 200;
export const TERRITORIAL_RISK_INTERSECTION_LIMIT = 100;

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

export const retryTerritorialAssessmentRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type RetryTerritorialAssessmentRequest = z.infer<
  typeof retryTerritorialAssessmentRequestSchema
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

/**
 * Explicit truncation metadata. Absent on snapshots produced before limits
 * were reported; consumers must treat that as "not reported", never as
 * "complete".
 */
export const territorialAnalysisLimitsSchema = z.object({
  layerLimit: z.number().int().positive(),
  riskLimit: z.number().int().positive(),
  layerTruncated: z.boolean(),
  riskTruncated: z.boolean(),
});
export type TerritorialAnalysisLimits = z.infer<
  typeof territorialAnalysisLimitsSchema
>;

/** Point-in-time snapshot of the spatial analysis; bump with the version. */
export const territorialAnalysisSchema = z.object({
  analysisVersion: z.literal(TERRITORIAL_ANALYSIS_VERSION),
  layerIntersections: z.array(territorialLayerIntersectionSchema),
  riskIntersections: z.array(territorialRiskIntersectionSchema),
  limits: territorialAnalysisLimitsSchema.optional(),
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
  analysisStatus: z.enum(TERRITORIAL_ANALYSIS_STATUSES),
  /** Bounded, user-safe failure summary; never a stack trace. */
  analysisError: z.string().nullable(),
  /** Review state; null until the analysis has completed. */
  status: z.enum(TERRITORIAL_ASSESSMENT_STATUSES).nullable(),
  areaM2: z.number().nonnegative().nullable(),
  areaHa: z.number().nonnegative().nullable(),
  layerIntersectionCount: z.number().int().nonnegative().nullable(),
  riskIntersectionCount: z.number().int().nonnegative().nullable(),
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
    centroid: territorialCentroidSchema.nullable(),
    geometry: geoJsonGeometrySchema,
    analysis: territorialAnalysisSchema.nullable(),
  });
export type TerritorialAssessment = z.infer<typeof territorialAssessmentSchema>;

export const listTerritorialAssessmentsResponseSchema = z.object({
  items: z.array(territorialAssessmentSummarySchema),
});
export type ListTerritorialAssessmentsResponse = z.infer<
  typeof listTerritorialAssessmentsResponseSchema
>;
