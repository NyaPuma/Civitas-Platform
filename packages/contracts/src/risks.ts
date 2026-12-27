import { z } from "zod";
import { geoJsonGeometrySchema } from "./geo.ts";
import { paginationSchema } from "./content.ts";

export const RISK_CATEGORIES = [
  "flood",
  "wildfire",
  "earthquake",
  "landslide",
  "industrial",
  "coastal",
  "other",
] as const;
export type RiskCategory = (typeof RISK_CATEGORIES)[number];

export const RISK_STATUSES = ["draft", "published", "archived"] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];

export const RISK_LEVELS = ["low", "medium", "high", "critical"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const RISK_FACTOR = z.number().int().min(1).max(5);

/** Deterministic score: probability x severity x exposure (1..125). */
export function riskLevelFor(
  probability: number,
  severity: number,
  exposure: number,
): RiskLevel {
  const score = probability * severity * exposure;
  if (score <= 8) return "low";
  if (score <= 27) return "medium";
  if (score <= 64) return "high";
  return "critical";
}

export const createRiskRequestSchema = z.object({
  name: z.string().trim().min(3).max(160),
  category: z.enum(RISK_CATEGORIES),
  description: z.string().trim().max(5_000).optional(),
  probability: RISK_FACTOR,
  severity: RISK_FACTOR,
  exposure: RISK_FACTOR,
  mitigation: z.string().trim().max(5_000).optional(),
  geometry: geoJsonGeometrySchema,
});
export type CreateRiskRequest = z.infer<typeof createRiskRequestSchema>;

export const updateRiskRequestSchema = z.object({
  status: z.enum(["published", "archived"]).optional(),
  mitigation: z.string().trim().max(5_000).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateRiskRequest = z.infer<typeof updateRiskRequestSchema>;

export const riskSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  category: z.enum(RISK_CATEGORIES),
  description: z.string().nullable(),
  probability: z.number().int(),
  severity: z.number().int(),
  exposure: z.number().int(),
  riskLevel: z.enum(RISK_LEVELS),
  mitigation: z.string().nullable(),
  status: z.enum(RISK_STATUSES),
  geometryType: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Risk = z.infer<typeof riskSchema>;

export const listRisksResponseSchema = z.object({
  items: z.array(riskSchema),
  pagination: paginationSchema.optional(),
});
export type ListRisksResponse = z.infer<typeof listRisksResponseSchema>;

/** Public projection: no author, workflow or internal scoring detail. */
export const publicRiskSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  category: z.enum(RISK_CATEGORIES),
  riskLevel: z.enum(RISK_LEVELS),
  mitigation: z.string().nullable(),
  geometryType: z.string(),
  geometry: z.object({
    type: z.string(),
    coordinates: z.array(z.unknown()),
  }),
});
export type PublicRisk = z.infer<typeof publicRiskSchema>;

export const listPublicRisksResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicRiskSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicRisksResponse = z.infer<
  typeof listPublicRisksResponseSchema
>;
