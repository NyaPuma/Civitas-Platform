import { z } from "zod";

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
});
export type ListPublicNoticesResponse = z.infer<
  typeof listPublicNoticesResponseSchema
>;
