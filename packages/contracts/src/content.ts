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
});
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
