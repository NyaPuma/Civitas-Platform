import { z } from "zod";

export const DOCUMENT_CATEGORIES = [
  "notice",
  "plan",
  "report",
  "map",
  "media",
  "other",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const ALLOWED_DOCUMENT_CONTENT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/json",
  "application/geo+json",
  "application/x-ndjson",
  "application/zip",
] as const;

export function isAllowedDocumentContentType(value: string): boolean {
  return (ALLOWED_DOCUMENT_CONTENT_TYPES as readonly string[]).includes(value);
}

export const documentSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  category: z.enum(DOCUMENT_CATEGORIES),
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string(),
  createdAt: z.string(),
});
export type Document = z.infer<typeof documentSchema>;

export const listDocumentsResponseSchema = z.object({
  items: z.array(documentSchema),
});
export type ListDocumentsResponse = z.infer<typeof listDocumentsResponseSchema>;

export const documentDownloadSchema = z.object({
  url: z.string(),
  expiresAt: z.string(),
});
export type DocumentDownload = z.infer<typeof documentDownloadSchema>;

export const documentUploadMetadataSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.enum(DOCUMENT_CATEGORIES),
});
export type DocumentUploadMetadata = z.infer<
  typeof documentUploadMetadataSchema
>;
