import { z } from "zod";

export const OPEN_DATA_PUBLICATION_STATES = [
  "draft",
  "published",
  "withdrawn",
] as const;
export type OpenDataPublicationState =
  (typeof OPEN_DATA_PUBLICATION_STATES)[number];

export const OPEN_DATA_LICENCES = [
  "CC-BY-4.0",
  "CC0-1.0",
  "OGL-3.0",
] as const;
export type OpenDataLicence = (typeof OPEN_DATA_LICENCES)[number];

export const OPEN_DATA_UPDATE_FREQUENCIES = [
  "continuous",
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
  "irregular",
] as const;
export type OpenDataUpdateFrequency =
  (typeof OPEN_DATA_UPDATE_FREQUENCIES)[number];

export const OPEN_DATA_DISTRIBUTION_FORMATS = ["geojson"] as const;
export type OpenDataDistributionFormat =
  (typeof OPEN_DATA_DISTRIBUTION_FORMATS)[number];

export const OPEN_DATA_EXPORT_STATES = [
  "queued",
  "running",
  "completed",
  "failed",
] as const;
export type OpenDataExportState = (typeof OPEN_DATA_EXPORT_STATES)[number];

export const OPEN_DATA_DEFAULT_LIST_LIMIT = 50;
export const OPEN_DATA_MAX_LIST_LIMIT = 100;
export const OPEN_DATA_MAX_PROPERTY_NAME_LENGTH = 100;
export const OPEN_DATA_MAX_PROPERTY_ALLOWLIST_SIZE = 100;

export const openDataPublicationStateSchema = z.enum(
  OPEN_DATA_PUBLICATION_STATES,
);
export const openDataLicenceSchema = z.enum(OPEN_DATA_LICENCES);
export const openDataUpdateFrequencySchema = z.enum(
  OPEN_DATA_UPDATE_FREQUENCIES,
);
export const openDataDistributionFormatSchema = z.enum(
  OPEN_DATA_DISTRIBUTION_FORMATS,
);
export const openDataExportStateSchema = z.enum(OPEN_DATA_EXPORT_STATES);

/** Property names are safe before they are used in a public projection. */
export const openDataPropertyNameSchema = z
  .string()
  .min(1)
  .max(OPEN_DATA_MAX_PROPERTY_NAME_LENGTH)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
export type OpenDataPropertyName = z.infer<typeof openDataPropertyNameSchema>;

export const openDataPropertyAllowlistSchema = z
  .array(openDataPropertyNameSchema)
  .max(OPEN_DATA_MAX_PROPERTY_ALLOWLIST_SIZE);
export type OpenDataPropertyAllowlist = z.infer<
  typeof openDataPropertyAllowlistSchema
>;

export const openDataDatasetInputSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullish(),
  /** The existing layer is owned by the same tenant as the dataset. */
  layerId: z.string().uuid(),
  licence: openDataLicenceSchema,
  updateFrequency: openDataUpdateFrequencySchema,
  format: openDataDistributionFormatSchema.default("geojson"),
  allowedProperties: openDataPropertyAllowlistSchema,
});
export type OpenDataDatasetInput = z.infer<typeof openDataDatasetInputSchema>;

export const openDataDatasetSchema = openDataDatasetInputSchema.extend({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  description: z.string().nullable(),
  status: openDataPublicationStateSchema,
  version: z.number().int().positive(),
  publishedAt: z.string().datetime().nullable(),
  withdrawnAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type OpenDataDataset = z.infer<typeof openDataDatasetSchema>;

export const openDataPaginationSchema = z.object({
  total: z.number().int().nonnegative(),
  limit: z.number().int().min(1).max(OPEN_DATA_MAX_LIST_LIMIT),
  offset: z.number().int().nonnegative(),
  hasMore: z.boolean(),
});
export type OpenDataPagination = z.infer<typeof openDataPaginationSchema>;

export const openDataDatasetListResponseSchema = z.object({
  items: z.array(openDataDatasetSchema),
  pagination: openDataPaginationSchema.optional(),
});
export type OpenDataDatasetListResponse = z.infer<
  typeof openDataDatasetListResponseSchema
>;

/** Public metadata deliberately excludes tenant, source and allowlist details. */
export const openDataPublicDatasetSchema = openDataDatasetSchema.pick({
  id: true,
  slug: true,
  title: true,
  description: true,
  licence: true,
  updateFrequency: true,
  format: true,
  publishedAt: true,
});
export type OpenDataPublicDataset = z.infer<typeof openDataPublicDatasetSchema>;

export const openDataPublicDatasetListResponseSchema = z.object({
  items: z.array(openDataPublicDatasetSchema),
  pagination: openDataPaginationSchema.optional(),
});
export type OpenDataPublicDatasetListResponse = z.infer<
  typeof openDataPublicDatasetListResponseSchema
>;

/** `[minLon, minLat, maxLon, maxLat]` in WGS84. */
export const openDataBboxSchema = z
  .tuple([
    z.number().finite().min(-180).max(180),
    z.number().finite().min(-90).max(90),
    z.number().finite().min(-180).max(180),
    z.number().finite().min(-90).max(90),
  ])
  .refine(([minLon, , maxLon]) => minLon <= maxLon, {
    message: "minLon must be <= maxLon",
  })
  .refine(([, minLat, , maxLat]) => minLat <= maxLat, {
    message: "minLat must be <= maxLat",
  });
export type OpenDataBbox = z.infer<typeof openDataBboxSchema>;

export const openDataFeatureQuerySchema = z.object({
  bbox: openDataBboxSchema.optional(),
  limit: z.coerce.number().int().min(1).max(OPEN_DATA_MAX_LIST_LIMIT).default(
    OPEN_DATA_DEFAULT_LIST_LIMIT,
  ),
  offset: z.coerce.number().int().nonnegative().default(0),
});
export type OpenDataFeatureQuery = z.infer<typeof openDataFeatureQuerySchema>;

export const openDataExportJobSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  datasetId: z.string().uuid(),
  status: openDataExportStateSchema,
  format: openDataDistributionFormatSchema.default("geojson"),
  featureCount: z.number().int().nonnegative().nullable(),
  bytes: z.number().int().nonnegative().nullable(),
  errorSummary: z.string().max(2000).nullable(),
  storageKey: z.string().max(2000).nullable(),
  downloadUrl: z.string().url().nullable(),
  createdAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
});
export type OpenDataExportJob = z.infer<typeof openDataExportJobSchema>;
