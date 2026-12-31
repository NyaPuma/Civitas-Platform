import { z } from "zod";

// ─── Transparency contracts ──────────────────────────────────────────────────

export const CONTRACT_STATUSES = [
  "planned",
  "open",
  "awarded",
  "executing",
  "concluded",
  "cancelled",
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const createTransparencyContractRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  contractorName: z.string().trim().min(2).max(300),
  procedureType: z.string().trim().min(1).max(120),
  amountCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  status: z.enum(CONTRACT_STATUSES).default("planned"),
  notice: z.string().trim().max(5000).optional(),
  baseUrl: z.string().url().max(500).optional(),
  startDate: z.string().date().optional(),
  endDate: z.string().date().optional(),
});
export type CreateTransparencyContractRequest = z.infer<
  typeof createTransparencyContractRequestSchema
>;

export const transparencyContractSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  contractorName: z.string(),
  procedureType: z.string(),
  amountCents: z.number(),
  status: z.enum(CONTRACT_STATUSES),
  notice: z.string().nullable(),
  baseUrl: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  version: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TransparencyContract = z.infer<
  typeof transparencyContractSchema
>;

// ─── KPI indicators (SDG aligned) ────────────────────────────────────────────

export const createKpiIndicatorRequestSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(200),
  unit: z.string().trim().min(1).max(60),
  targetValue: z.number().finite().optional(),
  sdgGoal: z.number().int().min(1).max(17).optional(),
});
export type CreateKpiIndicatorRequest = z.infer<
  typeof createKpiIndicatorRequestSchema
>;

export const recordKpiValueRequestSchema = z.object({
  periodLabel: z.string().trim().min(1).max(40),
  value: z.number().finite(),
});
export type RecordKpiValueRequest = z.infer<
  typeof recordKpiValueRequestSchema
>;

export const kpiValueSchema = z.object({
  periodLabel: z.string(),
  value: z.number(),
  recordedAt: z.string(),
});
export type KpiValue = z.infer<typeof kpiValueSchema>;

export const kpiIndicatorSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  unit: z.string(),
  targetValue: z.number().nullable(),
  sdgGoal: z.number().nullable(),
  active: z.boolean(),
  values: z.array(kpiValueSchema),
});
export type KpiIndicator = z.infer<typeof kpiIndicatorSchema>;

// ─── Municipal programme projects ────────────────────────────────────────────

export const PROGRAMME_PROJECT_STATUSES = [
  "planned",
  "ongoing",
  "completed",
  "suspended",
] as const;
export type ProgrammeProjectStatus =
  (typeof PROGRAMME_PROJECT_STATUSES)[number];

export const createProgrammeProjectRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: z.string().trim().max(5000).default(""),
  status: z.enum(PROGRAMME_PROJECT_STATUSES).default("planned"),
  budgetCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  executedCents: z
    .number()
    .int()
    .min(0)
    .max(Number.MAX_SAFE_INTEGER)
    .default(0),
  parish: z.string().trim().max(200).optional(),
  lon: z.number().min(-180).max(180).optional(),
  lat: z.number().min(-90).max(90).optional(),
});
export type CreateProgrammeProjectRequest = z.infer<
  typeof createProgrammeProjectRequestSchema
>;

export const programmeProjectSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  status: z.enum(PROGRAMME_PROJECT_STATUSES),
  budgetCents: z.number(),
  executedCents: z.number(),
  parish: z.string().nullable(),
  lon: z.number().nullable(),
  lat: z.number().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProgrammeProject = z.infer<typeof programmeProjectSchema>;

// ─── Transparency aggregate (public) ─────────────────────────────────────────

export const publicTransparencySchema = z.object({
  contracts: z.array(transparencyContractSchema),
  indicators: z.array(kpiIndicatorSchema),
  projects: z.array(programmeProjectSchema),
});
export type PublicTransparency = z.infer<typeof publicTransparencySchema>;

// ─── Consultation comments ───────────────────────────────────────────────────

export const CONSULTATION_TARGET_TYPES = [
  "document",
  "proposal",
  "plan",
  "other",
] as const;
export type ConsultationTargetType =
  (typeof CONSULTATION_TARGET_TYPES)[number];

export const createConsultationCommentRequestSchema = z.object({
  targetType: z.enum(CONSULTATION_TARGET_TYPES),
  targetId: z.string().trim().min(1).max(200),
  authorName: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(5000),
});
export type CreateConsultationCommentRequest = z.infer<
  typeof createConsultationCommentRequestSchema
>;

export const consultationCommentSchema = z.object({
  id: z.string().uuid(),
  targetType: z.enum(CONSULTATION_TARGET_TYPES),
  targetId: z.string(),
  authorName: z.string(),
  body: z.string(),
  status: z.enum(["pending", "published", "rejected"]),
  createdAt: z.string(),
});
export type ConsultationComment = z.infer<typeof consultationCommentSchema>;

// ─── Whistleblowing channel (RGPC / Lei 93/2021) ─────────────────────────────

export const WHISTLEBLOWING_CATEGORIES = [
  "corruption",
  "procurement",
  "environment",
  "public_health",
  "financial",
  "other",
] as const;
export type WhistleblowingCategory =
  (typeof WHISTLEBLOWING_CATEGORIES)[number];

export const createWhistleblowingReportRequestSchema = z.object({
  category: z.enum(WHISTLEBLOWING_CATEGORIES),
  body: z.string().trim().min(10).max(10000),
  pin: z.string().trim().min(4).max(12),
});
export type CreateWhistleblowingReportRequest = z.infer<
  typeof createWhistleblowingReportRequestSchema
>;

export const whistleblowingReportCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.string(),
  feedbackDueAt: z.string(),
  createdAt: z.string(),
});
export type WhistleblowingReportCreated = z.infer<
  typeof whistleblowingReportCreatedSchema
>;

export const whistleblowingStatusRequestSchema = z.object({
  code: z.string().trim().min(4).max(40),
  pin: z.string().trim().min(4).max(12),
});
export type WhistleblowingStatusRequest = z.infer<
  typeof whistleblowingStatusRequestSchema
>;

export const whistleblowingStatusSchema = z.object({
  code: z.string(),
  status: z.enum(["received", "under_review", "concluded"]),
  feedbackDueAt: z.string(),
  createdAt: z.string(),
});
export type WhistleblowingStatus = z.infer<typeof whistleblowingStatusSchema>;

// ─── Access to information requests (LADA) ───────────────────────────────────

export const INFORMATION_REQUEST_STATUSES = [
  "received",
  "answered",
  "extended",
  "refused",
] as const;
export type InformationRequestStatus =
  (typeof INFORMATION_REQUEST_STATUSES)[number];

export const createInformationRequestSchema = z.object({
  requesterName: z.string().trim().min(2).max(200),
  email: z.string().email().max(254),
  subject: z.string().trim().min(3).max(300),
  body: z.string().trim().min(10).max(10000),
});
export type CreateInformationRequest = z.infer<
  typeof createInformationRequestSchema
>;

export const informationRequestCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.enum(INFORMATION_REQUEST_STATUSES),
  legalDeadlineAt: z.string(),
  createdAt: z.string(),
});
export type InformationRequestCreated = z.infer<
  typeof informationRequestCreatedSchema
>;

export const informationRequestStatusRequestSchema = z.object({
  code: z.string().trim().min(4).max(40),
  email: z.string().email().max(254),
});
export type InformationRequestStatusRequest = z.infer<
  typeof informationRequestStatusRequestSchema
>;

export const informationRequestStatusSchema = z.object({
  code: z.string(),
  status: z.enum(INFORMATION_REQUEST_STATUSES),
  legalDeadlineAt: z.string(),
  answer: z.string().nullable(),
  createdAt: z.string(),
});
export type InformationRequestStatusResult = z.infer<
  typeof informationRequestStatusSchema
>;

// ─── Accessibility feedback ──────────────────────────────────────────────────

export const createAccessibilityFeedbackRequestSchema = z.object({
  pageUrl: z.string().trim().min(1).max(500),
  description: z.string().trim().min(3).max(5000),
  contact: z.string().trim().max(254).optional(),
});
export type CreateAccessibilityFeedbackRequest = z.infer<
  typeof createAccessibilityFeedbackRequestSchema
>;

export const accessibilityFeedbackCreatedSchema = z.object({
  id: z.string().uuid(),
  createdAt: z.string(),
});
export type AccessibilityFeedbackCreated = z.infer<
  typeof accessibilityFeedbackCreatedSchema
>;
