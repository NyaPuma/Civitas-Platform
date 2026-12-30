import { z } from "zod";
import { localeSchema } from "./locales.ts";
import { publicTenantBrandingSchema } from "./tenant-branding.ts";

export const tenantProfileSchema = z.object({
  tenantId: z.string().uuid(),
  emergencyPhone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  website: z.string().nullable(),
  notes: z.string().nullable(),
  defaultLocale: localeSchema.nullable(),
  basemapTilesUrl: z.string().max(500).nullable(),
  timeZone: z.string().refine(
  (value) => {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  },
  { message: "invalid IANA time zone" },
),
  updatedAt: z.string(),
});
export type TenantProfile = z.infer<typeof tenantProfileSchema>;

export const updateTenantProfileRequestSchema = z.object({
  emergencyPhone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().email().max(320).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  website: z.string().trim().url().max(300).nullable().optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
  defaultLocale: localeSchema.nullable().optional(),
  basemapTilesUrl: z
    .string()
    .trim()
    .max(500)
    .refine((value) => value.startsWith("https://"), {
      message: "basemap URL must use https",
    })
    .nullable()
    .optional(),
  timeZone: z.string().trim().min(1).max(64).refine(
  (value) => {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  },
  { message: "invalid IANA time zone" },
).optional(),
});
export type UpdateTenantProfileRequest = z.infer<
  typeof updateTenantProfileRequestSchema
>;

/** Public projection: contact details only, never internal notes. */
export const publicTenantInfoSchema = z.object({
  tenantId: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  emergencyPhone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  website: z.string().nullable(),
  defaultLocale: localeSchema.nullable(),
  basemapTilesUrl: z.string().max(500).nullable(),
  timeZone: z.string().default("Europe/Lisbon"),
  branding: publicTenantBrandingSchema.nullable(),
});
export type PublicTenantInfo = z.infer<typeof publicTenantInfoSchema>;
