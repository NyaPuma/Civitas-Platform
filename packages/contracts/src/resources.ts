import { z } from "zod";

export const RESOURCE_KINDS = [
  "vehicle",
  "team",
  "equipment",
  "facility",
] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const RESOURCE_STATUSES = [
  "available",
  "assigned",
  "out_of_service",
] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export const createResourceRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  kind: z.enum(RESOURCE_KINDS),
  category: z.string().trim().min(1).max(60),
  quantity: z.number().int().min(1).max(10_000).default(1),
  location: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(2_000).optional(),
});
export type CreateResourceRequest = z.infer<typeof createResourceRequestSchema>;

export const updateResourceRequestSchema = z.object({
  status: z.enum(RESOURCE_STATUSES),
  expectedVersion: z.number().int().positive(),
});
export type UpdateResourceRequest = z.infer<typeof updateResourceRequestSchema>;

export const resourceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.enum(RESOURCE_KINDS),
  category: z.string(),
  status: z.enum(RESOURCE_STATUSES),
  quantity: z.number().int().positive(),
  location: z.string().nullable(),
  notes: z.string().nullable(),
  geometry: z
    .object({
      lon: z.number().finite().min(-180).max(180),
      lat: z.number().finite().min(-90).max(90),
    })
    .nullable(),
  locationUpdatedAt: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Resource = z.infer<typeof resourceSchema>;

export const listResourcesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(300).optional(),
  kind: z.enum(RESOURCE_KINDS).optional(),
  status: z.enum(RESOURCE_STATUSES).optional(),
});
export type ListResourcesQuery = z.infer<typeof listResourcesQuerySchema>;

export const listResourcesResponseSchema = z.object({
  items: z.array(resourceSchema),
  nextCursor: z.string().nullable(),
});
export type ListResourcesResponse = z.infer<typeof listResourcesResponseSchema>;

export const updateResourceLocationRequestSchema = z.object({
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
});
export type UpdateResourceLocationRequest = z.infer<
  typeof updateResourceLocationRequestSchema
>;
