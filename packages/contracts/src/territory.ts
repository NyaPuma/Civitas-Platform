import { z } from "zod";
import { paginationSchema } from "./content.ts";
import { SUPPORT_POINT_KINDS } from "./support-points.ts";

// ─── Toponymy ────────────────────────────────────────────────────────────────

export const createToponymRequestSchema = z.object({
  streetName: z.string().trim().min(2).max(200),
  parish: z.string().trim().min(1).max(120),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{3}$/, "postal code must look like 1000-100")
    .optional(),
  previousNames: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  notes: z.string().trim().min(1).max(2000).optional(),
});
export type CreateToponymRequest = z.infer<typeof createToponymRequestSchema>;

export const updateToponymRequestSchema = z.object({
  streetName: z.string().trim().min(2).max(200).optional(),
  parish: z.string().trim().min(1).max(120).optional(),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{3}$/, "postal code must look like 1000-100")
    .nullable()
    .optional(),
  previousNames: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  notes: z.string().trim().min(1).max(2000).nullable().optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateToponymRequest = z.infer<typeof updateToponymRequestSchema>;

export const toponymSchema = z.object({
  id: z.string().uuid(),
  streetName: z.string(),
  parish: z.string(),
  postalCode: z.string().nullable(),
  previousNames: z.array(z.string()),
  notes: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Toponym = z.infer<typeof toponymSchema>;

export const listToponymsResponseSchema = z.object({
  items: z.array(toponymSchema),
  pagination: paginationSchema.optional(),
});
export type ListToponymsResponse = z.infer<typeof listToponymsResponseSchema>;

export const publicToponymSchema = toponymSchema.omit({
  notes: true,
  version: true,
  updatedAt: true,
});
export type PublicToponym = z.infer<typeof publicToponymSchema>;

export const listPublicToponymsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicToponymSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicToponymsResponse = z.infer<
  typeof listPublicToponymsResponseSchema
>;

// ─── Municipal land parcels (cadastre) ───────────────────────────────────────

export const PARCEL_OWNER_TYPES = [
  "municipal",
  "leased_out",
  "leased_in",
  "other",
] as const;
export type ParcelOwnerType = (typeof PARCEL_OWNER_TYPES)[number];

export const PARCEL_CONSERVATION_STATUSES = [
  "good",
  "degraded",
  "needs_attention",
  "unknown",
] as const;
export type ParcelConservationStatus =
  (typeof PARCEL_CONSERVATION_STATUSES)[number];

export const polygonGeometrySchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z.array(z.array(z.array(z.number()))),
});

export const createLandParcelRequestSchema = z.object({
  label: z.string().trim().min(2).max(200),
  parish: z.string().trim().min(1).max(120).optional(),
  ownerType: z.enum(PARCEL_OWNER_TYPES).default("municipal"),
  encumbrances: z.string().trim().min(1).max(2000).optional(),
  leaseNote: z.string().trim().min(1).max(2000).optional(),
  conservationStatus: z.enum(PARCEL_CONSERVATION_STATUSES).default("unknown"),
  geometry: polygonGeometrySchema,
});
export type CreateLandParcelRequest = z.infer<
  typeof createLandParcelRequestSchema
>;

export const updateLandParcelRequestSchema = z.object({
  label: z.string().trim().min(2).max(200).optional(),
  parish: z.string().trim().min(1).max(120).nullable().optional(),
  ownerType: z.enum(PARCEL_OWNER_TYPES).optional(),
  encumbrances: z.string().trim().min(1).max(2000).nullable().optional(),
  leaseNote: z.string().trim().min(1).max(2000).nullable().optional(),
  conservationStatus: z.enum(PARCEL_CONSERVATION_STATUSES).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateLandParcelRequest = z.infer<
  typeof updateLandParcelRequestSchema
>;

export const landParcelSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
  parish: z.string().nullable(),
  ownerType: z.enum(PARCEL_OWNER_TYPES),
  encumbrances: z.string().nullable(),
  leaseNote: z.string().nullable(),
  conservationStatus: z.enum(PARCEL_CONSERVATION_STATUSES),
  areaSquareMetres: z.number(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LandParcel = z.infer<typeof landParcelSchema>;

export const listLandParcelsResponseSchema = z.object({
  items: z.array(landParcelSchema),
  pagination: paginationSchema.optional(),
});
export type ListLandParcelsResponse = z.infer<
  typeof listLandParcelsResponseSchema
>;

// ─── Coverage analysis ───────────────────────────────────────────────────────

export const coverageQuerySchema = z.object({
  lon: z.coerce.number().finite().min(-180).max(180),
  lat: z.coerce.number().finite().min(-90).max(90),
});
export type CoverageQuery = z.infer<typeof coverageQuerySchema>;

export const coverageNearestSchema = z.object({
  kind: z.enum(SUPPORT_POINT_KINDS),
  name: z.string(),
  distanceMetres: z.number().nonnegative(),
  lon: z.number(),
  lat: z.number(),
});
export type CoverageNearest = z.infer<typeof coverageNearestSchema>;

export const coverageResponseSchema = z.object({
  point: z.object({
    lon: z.number(),
    lat: z.number(),
  }),
  nearestByKind: z.array(coverageNearestSchema),
});
export type CoverageResponse = z.infer<typeof coverageResponseSchema>;
