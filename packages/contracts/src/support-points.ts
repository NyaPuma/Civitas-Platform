import { z } from "zod";
import { paginationSchema } from "./content.ts";

export const SUPPORT_POINT_KINDS = [
  "shelter",
  "meeting_point",
  "health_facility",
  "fire_station",
  "police_station",
  "eco_point",
  "parking",
  "ev_charging",
  "bike_station",
  "pharmacy",
  "school",
  "hydrant",
  "climate_refuge",
  "tourist_poi",
  "other",
] as const;
export type SupportPointKind = (typeof SUPPORT_POINT_KINDS)[number];

export const createSupportPointRequestSchema = z.object({
  name: z.string().trim().min(2).max(160),
  kind: z.enum(SUPPORT_POINT_KINDS),
  address: z.string().trim().max(300).optional(),
  contact: z.string().trim().max(120).optional(),
  capacity: z.number().int().min(0).max(1_000_000).optional(),
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
});
export type CreateSupportPointRequest = z.infer<
  typeof createSupportPointRequestSchema
>;

export const updateSupportPointRequestSchema = z.object({
  active: z.boolean().optional(),
  capacity: z.number().int().min(0).max(1_000_000).nullable().optional(),
  contact: z.string().trim().max(120).nullable().optional(),
  occupiedCount: z.number().int().min(0).max(1_000_000).optional(),
  allowsAnimals: z.boolean().optional(),
  suppliesNote: z.string().trim().max(1000).nullable().optional(),
  fillLevelPercent: z.number().int().min(0).max(100).nullable().optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateSupportPointRequest = z.infer<
  typeof updateSupportPointRequestSchema
>;

export const supportPointSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.enum(SUPPORT_POINT_KINDS),
  address: z.string().nullable(),
  contact: z.string().nullable(),
  capacity: z.number().int().nullable(),
  occupiedCount: z.number().int(),
  allowsAnimals: z.boolean(),
  suppliesNote: z.string().nullable(),
  fillLevelPercent: z.number().int().nullable(),
  active: z.boolean(),
  lon: z.number(),
  lat: z.number(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SupportPoint = z.infer<typeof supportPointSchema>;

export const listSupportPointsResponseSchema = z.object({
  items: z.array(supportPointSchema),
  pagination: paginationSchema.optional(),
});
export type ListSupportPointsResponse = z.infer<
  typeof listSupportPointsResponseSchema
>;

/** Public projection: active points only, no contact or internal fields. */
export const publicSupportPointSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.enum(SUPPORT_POINT_KINDS),
  address: z.string().nullable(),
  capacity: z.number().int().nullable(),
  occupiedCount: z.number().int(),
  allowsAnimals: z.boolean(),
  fillLevelPercent: z.number().int().nullable(),
  lon: z.number(),
  lat: z.number(),
});
export type PublicSupportPoint = z.infer<typeof publicSupportPointSchema>;

export const listPublicSupportPointsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicSupportPointSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicSupportPointsResponse = z.infer<
  typeof listPublicSupportPointsResponseSchema
>;
