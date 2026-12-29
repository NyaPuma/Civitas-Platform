import { z } from "zod";
import { localeSchema } from "./locales.ts";
import { ROLES } from "./roles.ts";

export const loginRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const sessionUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  tenantId: z.string().uuid(),
  tenantSlug: z.string(),
  tenantName: z.string(),
  role: z.enum(ROLES),
  permissions: z.array(z.string()),
  platformAdmin: z.boolean(),
  mfaEnabled: z.boolean().default(false),
  locale: z.string().nullable(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const updateUserLocaleRequestSchema = z.object({
  locale: localeSchema,
});
export type UpdateUserLocaleRequest = z.infer<typeof updateUserLocaleRequestSchema>;

export const accessTokenClaimsSchema = z.object({
  sub: z.string().uuid(),
  tid: z.string().uuid(),
  sid: z.string().uuid(),
  role: z.enum(ROLES),
  perms: z.array(z.string()),
  iss: z.string(),
  aud: z.string(),
  iat: z.number(),
  exp: z.number(),
});
export type AccessTokenClaims = z.infer<typeof accessTokenClaimsSchema>;

export const provisionTenantRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(63)
    .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
  domain: z.string().trim().toLowerCase().min(3).max(253),
  adminEmail: z.string().trim().email().max(320),
  adminDisplayName: z.string().trim().min(1).max(120),
  adminPassword: z.string().min(12).max(200),
});
export type ProvisionTenantRequest = z.infer<typeof provisionTenantRequestSchema>;

export const platformTenantSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  status: z.enum(["active", "suspended"]),
  domains: z.array(z.string()),
  createdAt: z.string(),
});
export type PlatformTenant = z.infer<typeof platformTenantSchema>;

export const listPlatformTenantsResponseSchema = z.object({
  items: z.array(platformTenantSchema),
});
export type ListPlatformTenantsResponse = z.infer<
  typeof listPlatformTenantsResponseSchema
>;

export const updateTenantStatusRequestSchema = z.object({
  status: z.enum(["active", "suspended"]),
});
export type UpdateTenantStatusRequest = z.infer<
  typeof updateTenantStatusRequestSchema
>;

export const tenantStatusResponseSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  status: z.enum(["active", "suspended"]),
});
export type TenantStatusResponse = z.infer<typeof tenantStatusResponseSchema>;

export const provisionTenantResponseSchema = z.object({
  tenantId: z.string().uuid(),
  slug: z.string(),
  domain: z.string(),
  adminUserId: z.string().uuid(),
});
export type ProvisionTenantResponse = z.infer<
  typeof provisionTenantResponseSchema
>;
