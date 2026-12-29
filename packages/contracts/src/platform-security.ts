import { z } from "zod";
import { PERMISSIONS } from "./roles.ts";

// ─── MFA / sessions / GDPR self-service ──────────────────────────────────────

export const mfaPendingLoginSchema = z.object({
  mfaRequired: z.literal(true),
  enrollmentRequired: z.boolean(),
  challengeToken: z.string().min(32).max(200),
  /** Present once, only in enroll mode: the user scans/keys this secret. */
  enrollmentSecret: z.string().min(16).max(64).optional(),
  otpauthUrl: z.string().min(1).max(500).optional(),
});
export type MfaPendingLogin = z.infer<typeof mfaPendingLoginSchema>;

export const mfaVerifyRequestSchema = z.object({
  challengeToken: z.string().min(1).max(200),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "code must be 6 digits"),
});
export type MfaVerifyRequest = z.infer<typeof mfaVerifyRequestSchema>;

export const mfaSetupResponseSchema = z.object({
  secret: z.string().min(16).max(64),
  otpauthUrl: z.string().min(1).max(500),
});
export type MfaSetupResponse = z.infer<typeof mfaSetupResponseSchema>;

export const mfaEnableRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "code must be 6 digits"),
});
export type MfaEnableRequest = z.infer<typeof mfaEnableRequestSchema>;

export const mfaDisableRequestSchema = z.object({
  password: z.string().min(1).max(200),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "code must be 6 digits"),
});
export type MfaDisableRequest = z.infer<typeof mfaDisableRequestSchema>;

export const mfaStatusSchema = z.object({
  enabled: z.boolean(),
});
export type MfaStatus = z.infer<typeof mfaStatusSchema>;

export const userSessionSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  createdAt: z.string(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
  current: z.boolean(),
});
export type UserSession = z.infer<typeof userSessionSchema>;

export const listUserSessionsResponseSchema = z.object({
  items: z.array(userSessionSchema),
});
export type ListUserSessionsResponse = z.infer<
  typeof listUserSessionsResponseSchema
>;

export const deleteMeRequestSchema = z.object({
  password: z.string().min(1).max(200),
});
export type DeleteMeRequest = z.infer<typeof deleteMeRequestSchema>;

// ─── Privacy requests (DPO register) ─────────────────────────────────────────

export const PRIVACY_REQUEST_KINDS = [
  "export",
  "erasure",
  "access",
  "rectification",
  "restriction",
] as const;
export type PrivacyRequestKind = (typeof PRIVACY_REQUEST_KINDS)[number];

export const PRIVACY_REQUEST_STATUSES = [
  "received",
  "in_progress",
  "completed",
  "rejected",
] as const;
export type PrivacyRequestStatus =
  (typeof PRIVACY_REQUEST_STATUSES)[number];

export const createPrivacyRequestSchema = z.object({
  kind: z.enum(PRIVACY_REQUEST_KINDS),
  subjectEmail: z.string().trim().email().max(254),
  notes: z.string().trim().min(1).max(5000).optional(),
});
export type CreatePrivacyRequest = z.infer<typeof createPrivacyRequestSchema>;

export const updatePrivacyRequestSchema = z.object({
  status: z.enum(PRIVACY_REQUEST_STATUSES),
  notes: z.string().trim().min(1).max(5000).nullable().optional(),
});
export type UpdatePrivacyRequest = z.infer<typeof updatePrivacyRequestSchema>;

export const privacyRequestSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  kind: z.enum(PRIVACY_REQUEST_KINDS),
  subjectEmail: z.string(),
  status: z.enum(PRIVACY_REQUEST_STATUSES),
  notes: z.string().nullable(),
  dueAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PrivacyRequest = z.infer<typeof privacyRequestSchema>;

export const listPrivacyRequestsResponseSchema = z.object({
  items: z.array(privacyRequestSchema),
});
export type ListPrivacyRequestsResponse = z.infer<
  typeof listPrivacyRequestsResponseSchema
>;

// ─── OAuth2 API clients (client_credentials) ─────────────────────────────────

export const createApiClientRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  scopes: z.array(z.enum(PERMISSIONS)).max(20).default([]),
});
export type CreateApiClientRequest = z.infer<
  typeof createApiClientRequestSchema
>;

export const apiClientSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string(),
  clientId: z.string(),
  scopes: z.array(z.string()),
  status: z.enum(["active", "disabled"]),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ApiClient = z.infer<typeof apiClientSchema>;

export const listApiClientsResponseSchema = z.object({
  items: z.array(apiClientSchema),
});
export type ListApiClientsResponse = z.infer<typeof listApiClientsResponseSchema>;

export const createApiClientResponseSchema = apiClientSchema.extend({
  clientSecret: z.string().min(32).max(200),
});
export type CreateApiClientResponse = z.infer<
  typeof createApiClientResponseSchema
>;

export const oauthTokenRequestSchema = z.object({
  grantType: z.literal("client_credentials"),
  clientId: z.string().trim().min(1).max(200),
  clientSecret: z.string().min(1).max(500),
  scope: z.string().trim().max(1000).optional(),
});
export type OauthTokenRequest = z.infer<typeof oauthTokenRequestSchema>;

export const oauthTokenResponseSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal("Bearer"),
  expiresIn: z.number().int().positive(),
  scope: z.string(),
});
export type OauthTokenResponse = z.infer<typeof oauthTokenResponseSchema>;

// ─── Custom domains ──────────────────────────────────────────────────────────

export const addTenantDomainRequestSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(253)
    .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, "invalid domain"),
});
export type AddTenantDomainRequest = z.infer<
  typeof addTenantDomainRequestSchema
>;

export const tenantDomainSchema = z.object({
  domain: z.string(),
  isPrimary: z.boolean(),
  verified: z.boolean(),
  verificationToken: z.string().nullable(),
  createdAt: z.string(),
});
export type TenantDomain = z.infer<typeof tenantDomainSchema>;

export const listTenantDomainsResponseSchema = z.object({
  items: z.array(tenantDomainSchema),
});
export type ListTenantDomainsResponse = z.infer<
  typeof listTenantDomainsResponseSchema
>;
