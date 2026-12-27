import { z } from "zod";
import { paginationSchema } from "./content.ts";

export const BUSINESS_CATEGORIES = [
  "restaurant",
  "cafe",
  "retail",
  "repair",
  "construction",
  "professional",
  "health",
  "education",
  "transport",
  "other",
] as const;
export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const BUSINESS_STATUSES = ["draft", "published", "archived"] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const createBusinessListingRequestSchema = z.object({
  name: z.string().trim().min(2).max(200),
  category: z.enum(BUSINESS_CATEGORIES),
  description: z.string().trim().min(3).max(5000),
  address: z.string().trim().max(300).optional(),
  parish: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().max(200).email().optional().or(z.literal("")),
  website: z.string().trim().max(500).url().optional().or(z.literal("")),
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
});
export type CreateBusinessListingRequest = z.infer<
  typeof createBusinessListingRequestSchema
>;

export const updateBusinessListingRequestSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  category: z.enum(BUSINESS_CATEGORIES).optional(),
  description: z.string().trim().min(3).max(5000).optional(),
  address: z.string().trim().max(300).optional(),
  parish: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().max(200).email().optional().or(z.literal("")),
  website: z.string().trim().max(500).url().optional().or(z.literal("")),
  lon: z.number().min(-180).max(180).optional(),
  lat: z.number().min(-90).max(90).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateBusinessListingRequest = z.infer<
  typeof updateBusinessListingRequestSchema
>;

export const publishBusinessListingRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type PublishBusinessListingRequest = z.infer<
  typeof publishBusinessListingRequestSchema
>;

export const archiveBusinessListingRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type ArchiveBusinessListingRequest = z.infer<
  typeof archiveBusinessListingRequestSchema
>;

export const businessListingSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  category: z.enum(BUSINESS_CATEGORIES),
  description: z.string(),
  address: z.string().nullable(),
  parish: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  website: z.string().nullable(),
  lon: z.number(),
  lat: z.number(),
  status: z.enum(BUSINESS_STATUSES),
  publishAt: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BusinessListing = z.infer<typeof businessListingSchema>;

export const listBusinessListingsResponseSchema = z.object({
  items: z.array(businessListingSchema),
  pagination: paginationSchema.optional(),
});
export type ListBusinessListingsResponse = z.infer<
  typeof listBusinessListingsResponseSchema
>;

/** Public projection: includes contact info, no internal metadata. */
export const publicBusinessListingSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  category: z.enum(BUSINESS_CATEGORIES),
  description: z.string(),
  address: z.string().nullable(),
  parish: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  website: z.string().nullable(),
  lon: z.number(),
  lat: z.number(),
});
export type PublicBusinessListing = z.infer<typeof publicBusinessListingSchema>;

export const listPublicBusinessListingsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicBusinessListingSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicBusinessListingsResponse = z.infer<
  typeof listPublicBusinessListingsResponseSchema
>;
