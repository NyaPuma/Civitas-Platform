import { z } from "zod";

export const URBAN_LICENCE_KINDS = [
  "prior_notice",
  "licence",
  "alteration",
  "demolition",
] as const;
export type UrbanLicenceKind = (typeof URBAN_LICENCE_KINDS)[number];

export const URBAN_LICENCE_STATUSES = [
  "submitted",
  "in_review",
  "approved",
  "rejected",
  "concluded",
] as const;
export type UrbanLicenceStatus = (typeof URBAN_LICENCE_STATUSES)[number];

export const submitUrbanLicenceRequestSchema = z.object({
  applicantName: z.string().trim().min(2).max(200),
  applicantEmail: z.string().email().max(254),
  kind: z.enum(URBAN_LICENCE_KINDS),
  worksDescription: z.string().trim().min(3).max(5000),
  address: z.string().trim().min(3).max(300),
  parish: z.string().trim().min(1).max(200),
  estimatedCostCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});
export type SubmitUrbanLicenceRequest = z.infer<
  typeof submitUrbanLicenceRequestSchema
>;

export const urbanLicenceCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.enum(URBAN_LICENCE_STATUSES),
  createdAt: z.string(),
});
export type UrbanLicenceCreated = z.infer<typeof urbanLicenceCreatedSchema>;

export const urbanLicenceStatusRequestSchema = z.object({
  code: z.string().trim().min(4).max(40),
  email: z.string().email().max(254),
});
export type UrbanLicenceStatusRequest = z.infer<
  typeof urbanLicenceStatusRequestSchema
>;

export const urbanLicenceStatusSchema = z.object({
  code: z.string(),
  kind: z.enum(URBAN_LICENCE_KINDS),
  status: z.enum(URBAN_LICENCE_STATUSES),
  address: z.string(),
  parish: z.string(),
  decisionNote: z.string().nullable(),
  paymentReference: z.string().nullable(),
  inspections: z.array(
    z.object({
      scheduledOn: z.string(),
      kind: z.string(),
      result: z.string(),
      notes: z.string().nullable(),
    }),
  ),
  createdAt: z.string(),
});
export type UrbanLicenceStatusResult = z.infer<typeof urbanLicenceStatusSchema>;

export const createUrbanInspectionRequestSchema = z.object({
  licenceId: z.string().uuid(),
  scheduledOn: z.string().date(),
  kind: z.enum(["preliminary", "final"]),
  notes: z.string().trim().max(2000).optional(),
});
export type CreateUrbanInspectionRequest = z.infer<
  typeof createUrbanInspectionRequestSchema
>;

export const createEnforcementReportRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: z.string().trim().min(3).max(5000),
  address: z.string().trim().max(300).optional(),
  parish: z.string().trim().max(200).optional(),
  lon: z.number().min(-180).max(180).optional(),
  lat: z.number().min(-90).max(90).optional(),
  offenderName: z.string().trim().max(200).optional(),
  fineCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  incidentId: z.string().uuid().optional(),
});
export type CreateEnforcementReportRequest = z.infer<
  typeof createEnforcementReportRequestSchema
>;

export const enforcementReportSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  title: z.string(),
  description: z.string(),
  status: z.enum(["open", "under_review", "decided", "closed"]),
  fineCents: z.number().nullable(),
  offenderName: z.string().nullable(),
  incidentId: z.string().uuid().nullable(),
  createdAt: z.string(),
});
export type EnforcementReport = z.infer<typeof enforcementReportSchema>;
