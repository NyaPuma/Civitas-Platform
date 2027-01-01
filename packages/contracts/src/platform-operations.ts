import { z } from "zod";

export const CONNECTOR_KINDS = [
  "iap",
  "estado_notificacoes",
  "gap_sms",
  "ppap",
  "base",
  "dgt",
  "icnf",
  "anepec_cap",
  "snig",
  "autenticacao_gov",
] as const;
export type ConnectorKind = (typeof CONNECTOR_KINDS)[number];

export const upsertConnectorRequestSchema = z.object({
  kind: z.enum(CONNECTOR_KINDS),
  enabled: z.boolean(),
  baseUrl: z.string().url().max(500).optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type UpsertConnectorRequest = z.infer<
  typeof upsertConnectorRequestSchema
>;

export const connectorSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(CONNECTOR_KINDS),
  enabled: z.boolean(),
  configured: z.boolean(),
  baseUrl: z.string().nullable(),
  notes: z.string().nullable(),
  updatedAt: z.string(),
});
export type Connector = z.infer<typeof connectorSchema>;

export const FEDERATION_RESOURCES = ["resources", "layers", "support_points"] as const;
export type FederationResource = (typeof FEDERATION_RESOURCES)[number];

export const createFederationAgreementRequestSchema = z.object({
  grantorTenantId: z.string().uuid(),
  granteeTenantId: z.string().uuid(),
  resources: z.array(z.enum(FEDERATION_RESOURCES)).min(1),
  expiresOn: z.string().date().optional(),
});
export type CreateFederationAgreementRequest = z.infer<
  typeof createFederationAgreementRequestSchema
>;

export const federationAgreementSchema = z.object({
  id: z.string().uuid(),
  grantorTenantId: z.string().uuid(),
  granteeTenantId: z.string().uuid(),
  resources: z.array(z.string()),
  status: z.enum(["active", "suspended", "expired"]),
  expiresOn: z.string().nullable(),
  createdAt: z.string(),
});
export type FederationAgreement = z.infer<typeof federationAgreementSchema>;

export const PLATFORM_INCIDENT_SEVERITIES = [
  "low",
  "medium",
  "high",
  "critical",
] as const;
export type PlatformIncidentSeverity =
  (typeof PLATFORM_INCIDENT_SEVERITIES)[number];

export const createPlatformIncidentRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  severity: z.enum(PLATFORM_INCIDENT_SEVERITIES),
  summary: z.string().trim().min(3).max(5000),
  detectedAt: z.string().datetime().optional(),
});
export type CreatePlatformIncidentRequest = z.infer<
  typeof createPlatformIncidentRequestSchema
>;

export const updatePlatformIncidentRequestSchema = z.object({
  status: z.enum(["detected", "notified", "contained", "resolved"]).optional(),
  notifiedAt: z.string().datetime().nullable().optional(),
  summary: z.string().trim().min(3).max(5000).optional(),
});
export type UpdatePlatformIncidentRequest = z.infer<
  typeof updatePlatformIncidentRequestSchema
>;

export const platformIncidentSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  severity: z.enum(PLATFORM_INCIDENT_SEVERITIES),
  status: z.enum(["detected", "notified", "contained", "resolved"]),
  summary: z.string(),
  detectedAt: z.string(),
  notifiedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PlatformIncident = z.infer<typeof platformIncidentSchema>;

// ─── AI governance (municipal) ───────────────────────────────────────────────

export const createAiSystemRequestSchema = z.object({
  name: z.string().trim().min(2).max(200),
  purpose: z.string().trim().min(3).max(1000),
  riskLevel: z.enum(["low", "medium", "high"]),
  humanReviewRequired: z.boolean().default(true),
  ownerName: z.string().trim().min(2).max(200),
});
export type CreateAiSystemRequest = z.infer<typeof createAiSystemRequestSchema>;

export const aiTriageSuggestionRequestSchema = z.object({
  subjectType: z.enum(["incident", "service_request"]),
  subjectId: z.string().uuid(),
  text: z.string().trim().min(3).max(5000),
});
export type AiTriageSuggestionRequest = z.infer<
  typeof aiTriageSuggestionRequestSchema
>;
