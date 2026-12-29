import { z } from "zod";

// ─── Pagination ──────────────────────────────────────────────────────────────

export const paginationSchema = z.object({
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive().max(200),
  offset: z.number().int().nonnegative(),
  hasMore: z.boolean(),
});
export type Pagination = z.infer<typeof paginationSchema>;

export const listParamsSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});
export type ListParams = z.infer<typeof listParamsSchema>;

export const NOTICE_SEVERITIES = ["info", "warning", "danger"] as const;
export type NoticeSeverity = (typeof NOTICE_SEVERITIES)[number];

export const NOTICE_VISIBILITIES = ["public", "internal"] as const;
export type NoticeVisibility = (typeof NOTICE_VISIBILITIES)[number];

export const NOTICE_STATUSES = ["draft", "published", "archived"] as const;
export type NoticeStatus = (typeof NOTICE_STATUSES)[number];

export const createNoticeRequestSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    body: z.string().trim().min(3).max(20_000),
    severity: z.enum(NOTICE_SEVERITIES).default("info"),
    visibility: z.enum(NOTICE_VISIBILITIES).default("public"),
    startsAt: z.string().datetime().optional(),
    endsAt: z.string().datetime().optional(),
    affectedArea: z.string().trim().min(1).max(200).optional(),
    guidance: z.string().trim().min(1).max(2000).optional(),
  })
  .refine(
    (value) =>
      !value.startsAt ||
      !value.endsAt ||
      new Date(value.endsAt) > new Date(value.startsAt),
    { message: "endsAt must be after startsAt" },
  );
export type CreateNoticeRequest = z.infer<typeof createNoticeRequestSchema>;

export const updateNoticeRequestSchema = z.object({
  status: z.enum(["published", "archived"]).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateNoticeRequest = z.infer<typeof updateNoticeRequestSchema>;

export const noticeSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  severity: z.enum(NOTICE_SEVERITIES),
  visibility: z.enum(NOTICE_VISIBILITIES),
  status: z.enum(NOTICE_STATUSES),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  affectedArea: z.string().nullable(),
  guidance: z.string().nullable(),
  archivedAt: z.string().nullable(),
  archiveHash: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Notice = z.infer<typeof noticeSchema>;

export const listNoticesResponseSchema = z.object({
  items: z.array(noticeSchema),
  pagination: paginationSchema.optional(),
});
export type ListNoticesResponse = z.infer<typeof listNoticesResponseSchema>;

/** Public projection: no internal fields, no author, no workflow state. */
export const publicNoticeSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  severity: z.enum(NOTICE_SEVERITIES),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  affectedArea: z.string().nullable(),
  guidance: z.string().nullable(),
});

/** Frozen edict record: publication/withdrawal dates + content hash. */
export const noticeCertificateSchema = publicNoticeSchema.extend({
  archivedAt: z.string(),
  archiveHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type NoticeCertificate = z.infer<typeof noticeCertificateSchema>;
export type PublicNotice = z.infer<typeof publicNoticeSchema>;

export const listPublicNoticesResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicNoticeSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicNoticesResponse = z.infer<
  typeof listPublicNoticesResponseSchema
>;

export const EVENT_CATEGORIES = [
  "culture",
  "sport",
  "market",
  "meeting",
  "festival",
  "other",
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_STATUSES = ["draft", "published", "archived"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** A WGS84 point, bounded before it reaches PostGIS. */
export const eventGeometrySchema = z.object({
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
});
export type EventGeometry = z.infer<typeof eventGeometrySchema>;

export const createEventRequestSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    body: z.string().trim().min(3).max(20_000),
    category: z.enum(EVENT_CATEGORIES),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    placeLabel: z.string().trim().max(200).optional(),
    parish: z.string().trim().min(1).max(120).optional(),
    accessibility: z.string().trim().min(1).max(500).optional(),
    geometry: eventGeometrySchema.optional(),
  })
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: "endsAt must be after startsAt",
  });
export type CreateEventRequest = z.infer<typeof createEventRequestSchema>;

export const updateEventRequestSchema = z.object({
  status: z.enum(["published", "archived"]),
  expectedVersion: z.number().int().positive(),
});
export type UpdateEventRequest = z.infer<typeof updateEventRequestSchema>;

export const eventItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  category: z.enum(EVENT_CATEGORIES),
  startsAt: z.string(),
  endsAt: z.string(),
  placeLabel: z.string().nullable(),
  parish: z.string().nullable(),
  accessibility: z.string().nullable(),
  geometry: eventGeometrySchema.nullable(),
  status: z.enum(EVENT_STATUSES),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EventItem = z.infer<typeof eventItemSchema>;

export const listEventsResponseSchema = z.object({
  items: z.array(eventItemSchema),
  pagination: paginationSchema.optional(),
});
export type ListEventsResponse = z.infer<typeof listEventsResponseSchema>;

/** Public projection: no workflow state, version or authorship. */
export const publicEventSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  category: z.enum(EVENT_CATEGORIES),
  startsAt: z.string(),
  endsAt: z.string(),
  placeLabel: z.string().nullable(),
  parish: z.string().nullable(),
  accessibility: z.string().nullable(),
  geometry: eventGeometrySchema.nullable(),
});
export type PublicEvent = z.infer<typeof publicEventSchema>;

export const listPublicEventsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicEventSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicEventsResponse = z.infer<
  typeof listPublicEventsResponseSchema
>;

// ─── Editorial articles ──────────────────────────────────────────────────────

export const EDITORIAL_STATUSES = [
  "draft",
  "in_review",
  "approved",
  "archived",
] as const;
export type EditorialStatus = (typeof EDITORIAL_STATUSES)[number];

export const EDITORIAL_REVISION_ACTIONS = [
  "created",
  "updated",
  "submitted",
  "approved",
  "requested_changes",
  "archived",
] as const;
export type EditorialRevisionAction =
  (typeof EDITORIAL_REVISION_ACTIONS)[number];

export const createEditorialArticleRequestSchema = z.object({
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(3).max(20_000),
});
export type CreateEditorialArticleRequest = z.infer<
  typeof createEditorialArticleRequestSchema
>;

export const updateEditorialArticleRequestSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  body: z.string().trim().min(3).max(20_000).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateEditorialArticleRequest = z.infer<
  typeof updateEditorialArticleRequestSchema
>;

export const submitEditorialArticleRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type SubmitEditorialArticleRequest = z.infer<
  typeof submitEditorialArticleRequestSchema
>;

export const approveEditorialArticleRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
  publishAt: z.string().datetime(),
});
export type ApproveEditorialArticleRequest = z.infer<
  typeof approveEditorialArticleRequestSchema
>;

export const requestChangesEditorialArticleRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
  note: z.string().trim().min(1).max(2000),
});
export type RequestChangesEditorialArticleRequest = z.infer<
  typeof requestChangesEditorialArticleRequestSchema
>;

export const archiveEditorialArticleRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type ArchiveEditorialArticleRequest = z.infer<
  typeof archiveEditorialArticleRequestSchema
>;

export const editorialArticleSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  status: z.enum(EDITORIAL_STATUSES),
  publishAt: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EditorialArticle = z.infer<typeof editorialArticleSchema>;

export const listEditorialArticlesResponseSchema = z.object({
  items: z.array(editorialArticleSchema),
  pagination: paginationSchema.optional(),
});
export type ListEditorialArticlesResponse = z.infer<
  typeof listEditorialArticlesResponseSchema
>;

export const editorialArticleRevisionSchema = z.object({
  id: z.string().uuid(),
  articleId: z.string().uuid(),
  version: z.number().int().positive(),
  action: z.enum(EDITORIAL_REVISION_ACTIONS),
  actorId: z.string().uuid(),
  note: z.string().nullable(),
  changedFields: z.array(z.string()),
  createdAt: z.string(),
});
export type EditorialArticleRevision = z.infer<
  typeof editorialArticleRevisionSchema
>;

export const listEditorialArticleRevisionsResponseSchema = z.object({
  items: z.array(editorialArticleRevisionSchema),
});
export type ListEditorialArticleRevisionsResponse = z.infer<
  typeof listEditorialArticleRevisionsResponseSchema
>;

/** Public projection: only id, title, body, publishAt. No internal metadata. */
export const publicEditorialArticleSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  publishAt: z.string(),
});
export type PublicEditorialArticle = z.infer<
  typeof publicEditorialArticleSchema
>;

export const listPublicEditorialArticlesResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicEditorialArticleSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicEditorialArticlesResponse = z.infer<
  typeof listPublicEditorialArticlesResponseSchema
>;

// ─── Job postings ────────────────────────────────────────────────────────────

export const JOB_EMPLOYMENT_TYPES = [
  "full_time",
  "part_time",
  "contract",
  "internship",
  "temporary",
] as const;
export type JobEmploymentType = (typeof JOB_EMPLOYMENT_TYPES)[number];

export const JOB_STATUSES = ["draft", "published", "closed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const createJobPostingRequestSchema = z.object({
  title: z.string().trim().min(3).max(200),
  department: z.string().trim().min(2).max(200),
  description: z.string().trim().min(3).max(20_000),
  requirements: z.string().trim().max(10_000).optional(),
  location: z.string().trim().max(200).optional(),
  employmentType: z.enum(JOB_EMPLOYMENT_TYPES),
  applicationDeadline: z.string().datetime(),
});
export type CreateJobPostingRequest = z.infer<
  typeof createJobPostingRequestSchema
>;

export const updateJobPostingRequestSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  department: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().min(3).max(20_000).optional(),
  requirements: z.string().trim().max(10_000).optional(),
  location: z.string().trim().max(200).optional(),
  employmentType: z.enum(JOB_EMPLOYMENT_TYPES).optional(),
  applicationDeadline: z.string().datetime().optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateJobPostingRequest = z.infer<
  typeof updateJobPostingRequestSchema
>;

export const publishJobPostingRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type PublishJobPostingRequest = z.infer<
  typeof publishJobPostingRequestSchema
>;

export const closeJobPostingRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type CloseJobPostingRequest = z.infer<
  typeof closeJobPostingRequestSchema
>;

export const jobPostingSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  department: z.string(),
  description: z.string(),
  requirements: z.string().nullable(),
  location: z.string().nullable(),
  employmentType: z.enum(JOB_EMPLOYMENT_TYPES),
  status: z.enum(JOB_STATUSES),
  publishAt: z.string().nullable(),
  applicationDeadline: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JobPosting = z.infer<typeof jobPostingSchema>;

export const listJobPostingsResponseSchema = z.object({
  items: z.array(jobPostingSchema),
  pagination: paginationSchema.optional(),
});
export type ListJobPostingsResponse = z.infer<
  typeof listJobPostingsResponseSchema
>;

/** Public projection: no internal fields, no author, no workflow state. */
export const publicJobPostingSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  department: z.string(),
  description: z.string(),
  requirements: z.string().nullable(),
  location: z.string().nullable(),
  employmentType: z.enum(JOB_EMPLOYMENT_TYPES),
  applicationDeadline: z.string(),
});
export type PublicJobPosting = z.infer<typeof publicJobPostingSchema>;

export const listPublicJobPostingsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicJobPostingSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicJobPostingsResponse = z.infer<
  typeof listPublicJobPostingsResponseSchema
>;

// ─── FAQ ─────────────────────────────────────────────────────────────────────

export const createFaqRequestSchema = z.object({
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(3).max(10_000),
  category: z.string().trim().min(1).max(60).default("general"),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
  published: z.boolean().default(false),
});
export type CreateFaqRequest = z.infer<typeof createFaqRequestSchema>;

export const updateFaqRequestSchema = z.object({
  question: z.string().trim().min(3).max(300).optional(),
  answer: z.string().trim().min(3).max(10_000).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  published: z.boolean().optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateFaqRequest = z.infer<typeof updateFaqRequestSchema>;

export const faqSchema = z.object({
  id: z.string().uuid(),
  question: z.string(),
  answer: z.string(),
  category: z.string(),
  sortOrder: z.number().int(),
  published: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Faq = z.infer<typeof faqSchema>;

export const listFaqsResponseSchema = z.object({
  items: z.array(faqSchema),
  pagination: paginationSchema.optional(),
});
export type ListFaqsResponse = z.infer<typeof listFaqsResponseSchema>;

export const publicFaqSchema = z.object({
  id: z.string().uuid(),
  question: z.string(),
  answer: z.string(),
  category: z.string(),
});
export type PublicFaq = z.infer<typeof publicFaqSchema>;

export const listPublicFaqsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicFaqSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicFaqsResponse = z.infer<typeof listPublicFaqsResponseSchema>;

// ─── Alert subscriptions ─────────────────────────────────────────────────────

export const createAlertSubscriptionRequestSchema = z.object({
  email: z.string().trim().email().max(254),
  parish: z.string().trim().min(1).max(120).optional(),
  topics: z
    .array(z.string().trim().min(1).max(60))
    .max(20)
    .default([]),
});
export type CreateAlertSubscriptionRequest = z.infer<
  typeof createAlertSubscriptionRequestSchema
>;

export const unsubscribeAlertRequestSchema = z.object({
  token: z.string().uuid(),
});
export type UnsubscribeAlertRequest = z.infer<
  typeof unsubscribeAlertRequestSchema
>;

/** Staff projection: the unsubscribe token is never listed. */
export const alertSubscriptionSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  parish: z.string().nullable(),
  topics: z.array(z.string()),
  status: z.enum(["active", "unsubscribed"]),
  consentAt: z.string(),
  createdAt: z.string(),
});
export type AlertSubscription = z.infer<typeof alertSubscriptionSchema>;

export const listAlertSubscriptionsResponseSchema = z.object({
  items: z.array(alertSubscriptionSchema),
  pagination: paginationSchema.optional(),
});
export type ListAlertSubscriptionsResponse = z.infer<
  typeof listAlertSubscriptionsResponseSchema
>;

// ─── Municipal service status ────────────────────────────────────────────────

export const SERVICE_STATUS_VALUES = [
  "ok",
  "degraded",
  "outage",
  "maintenance",
  "planned",
] as const;
export type ServiceStatusValue = (typeof SERVICE_STATUS_VALUES)[number];

export const upsertServiceStatusRequestSchema = z.object({
  serviceKey: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/, "invalid service key"),
  label: z.string().trim().min(2).max(120),
  status: z.enum(SERVICE_STATUS_VALUES),
  note: z.string().trim().min(1).max(1000).optional(),
});
export type UpsertServiceStatusRequest = z.infer<
  typeof upsertServiceStatusRequestSchema
>;

export const serviceStatusReportSchema = z.object({
  id: z.string().uuid(),
  serviceKey: z.string(),
  label: z.string(),
  status: z.enum(SERVICE_STATUS_VALUES),
  note: z.string().nullable(),
  version: z.number().int().positive(),
  updatedAt: z.string(),
});
export type ServiceStatusReport = z.infer<typeof serviceStatusReportSchema>;

export const listServiceStatusReportsResponseSchema = z.object({
  items: z.array(serviceStatusReportSchema),
  pagination: paginationSchema.optional(),
});
export type ListServiceStatusReportsResponse = z.infer<
  typeof listServiceStatusReportsResponseSchema
>;

export const publicServiceStatusSchema = z.object({
  serviceKey: z.string(),
  label: z.string(),
  status: z.enum(SERVICE_STATUS_VALUES),
  note: z.string().nullable(),
  updatedAt: z.string(),
});
export type PublicServiceStatus = z.infer<typeof publicServiceStatusSchema>;

export const listPublicServiceStatusResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicServiceStatusSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicServiceStatusResponse = z.infer<
  typeof listPublicServiceStatusResponseSchema
>;

// ─── Service directory details (per tenant) ──────────────────────────────────

export const upsertServiceDirectoryRequestSchema = z.object({
  serviceKey: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/, "invalid service key"),
  requirements: z.string().trim().min(1).max(5000).optional(),
  feeText: z.string().trim().min(1).max(500).optional(),
  deadlineText: z.string().trim().min(1).max(500).optional(),
  hoursText: z.string().trim().min(1).max(500).optional(),
  submissionHref: z.string().trim().min(1).max(300).optional(),
});
export type UpsertServiceDirectoryRequest = z.infer<
  typeof upsertServiceDirectoryRequestSchema
>;

export const serviceDirectoryEntrySchema = z.object({
  serviceKey: z.string(),
  requirements: z.string().nullable(),
  feeText: z.string().nullable(),
  deadlineText: z.string().nullable(),
  hoursText: z.string().nullable(),
  submissionHref: z.string().nullable(),
  version: z.number().int().positive(),
  updatedAt: z.string(),
});
export type ServiceDirectoryEntry = z.infer<typeof serviceDirectoryEntrySchema>;

export const listServiceDirectoryResponseSchema = z.object({
  items: z.array(serviceDirectoryEntrySchema),
  pagination: paginationSchema.optional(),
});
export type ListServiceDirectoryResponse = z.infer<
  typeof listServiceDirectoryResponseSchema
>;

export const listPublicServiceDirectoryResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(serviceDirectoryEntrySchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicServiceDirectoryResponse = z.infer<
  typeof listPublicServiceDirectoryResponseSchema
>;
