import { z } from "zod";

export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/, "Expected #rrggbb");
export const tenantBrandingFontKeys = ["hyperlegible", "source-serif", "plex-sans"] as const;
export const tenantBrandingFontKeySchema = z.enum(tenantBrandingFontKeys);

export const tenantBrandingSchema = z.object({
  tenantId: z.string().uuid(),
  accentColor: hexColorSchema,
  surfaceTint: hexColorSchema,
  fontKey: tenantBrandingFontKeySchema,
  hasLogo: z.boolean(),
  logoAlt: z.string().nullable(),
  logoVersion: z.number().int().nonnegative(),
  updatedAt: z.string(),
});
export type TenantBranding = z.infer<typeof tenantBrandingSchema>;

export const updateTenantBrandingRequestSchema = z.object({
  accentColor: hexColorSchema.optional(),
  surfaceTint: hexColorSchema.optional(),
  fontKey: tenantBrandingFontKeySchema.optional(),
  logoAlt: z.string().trim().min(1).max(160).nullable().optional(),
});
export type UpdateTenantBrandingRequest = z.infer<typeof updateTenantBrandingRequestSchema>;

export const uploadTenantLogoRequestSchema = z.object({
  contentType: z.enum(["image/png", "image/webp"]),
  altText: z.string().trim().min(1).max(160),
  dataBase64: z.string().min(1),
});
export type UploadTenantLogoRequest = z.infer<typeof uploadTenantLogoRequestSchema>;

export const publicTenantBrandingSchema = tenantBrandingSchema.omit({
  tenantId: true,
  updatedAt: true,
});
export type PublicTenantBranding = z.infer<typeof publicTenantBrandingSchema>;

export const tenantBrandingDefaults = {
  accentColor: "#7a2530",
  surfaceTint: "#f6f1e6",
  fontKey: "hyperlegible",
  hasLogo: false,
  logoAlt: null,
  logoVersion: 0,
} as const;

/**
 * Host resolution payload. A cached or rolling-deploy entry written before
 * branding existed has no `branding`, so it defaults instead of failing.
 */
export const resolvedTenantSchema = z.object({
  tenantId: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  status: z.string(),
  defaultLocale: z.string().nullable().default(null),
  timeZone: z.string().default("Europe/Lisbon"),
  basemapTilesUrl: z.string().max(500).nullable().default(null),
  branding: publicTenantBrandingSchema.default(tenantBrandingDefaults),
});
export type ResolvedTenant = z.infer<typeof resolvedTenantSchema>;
