import { z } from "zod";
import { bboxSchema } from "./geo.ts";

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

export const OPEN_DATA_DISTRIBUTION_FORMATS = [
  "geojson",
  "json",
  "csv",
] as const;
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
export const OPEN_DATA_MAX_METADATA_ITEMS = 50;
export const OPEN_DATA_MAX_METADATA_ITEM_LENGTH = 100;
export const OPEN_DATA_MAX_DISTRIBUTION_FORMATS = 10;
export const OPEN_DATA_MAX_PUBLISHER_LENGTH = 200;
export const OPEN_DATA_MAX_CONTACT_LENGTH = 320;
export const OPEN_DATA_MAX_PROVENANCE_ENTRIES = 20;
export const OPEN_DATA_MAX_PROVENANCE_VALUE_LENGTH = 2000;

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

export const openDataTemporalCoverageSchema = z
  .object({
    start: z.string().datetime().nullable(),
    end: z.string().datetime().nullable(),
  })
  .refine(
    ({ start, end }) =>
      start === null || end === null || Date.parse(start) <= Date.parse(end),
    { message: "temporal coverage start must be <= end", path: ["end"] },
  );
export type OpenDataTemporalCoverage = z.infer<
  typeof openDataTemporalCoverageSchema
>;

const openDataMetadataItemSchema = z
  .string()
  .trim()
  .min(1)
  .max(OPEN_DATA_MAX_METADATA_ITEM_LENGTH);
const openDataMetadataItemsAreUnique = (items: string[]): boolean =>
  new Set(items).size === items.length;

export const openDataKeywordsSchema = z
  .array(openDataMetadataItemSchema)
  .max(OPEN_DATA_MAX_METADATA_ITEMS)
  .refine(openDataMetadataItemsAreUnique, {
    message: "keywords must be unique",
  });
export type OpenDataKeywords = z.infer<typeof openDataKeywordsSchema>;

export const openDataCategoriesSchema = z
  .array(openDataMetadataItemSchema)
  .max(OPEN_DATA_MAX_METADATA_ITEMS)
  .refine(openDataMetadataItemsAreUnique, {
    message: "categories must be unique",
  });
export type OpenDataCategories = z.infer<typeof openDataCategoriesSchema>;

export const openDataPublisherSchema = z
  .string()
  .trim()
  .min(1)
  .max(OPEN_DATA_MAX_PUBLISHER_LENGTH);
export type OpenDataPublisher = z.infer<typeof openDataPublisherSchema>;

export const openDataContactSchema = z
  .string()
  .trim()
  .min(1)
  .max(OPEN_DATA_MAX_CONTACT_LENGTH);
export type OpenDataContact = z.infer<typeof openDataContactSchema>;

export const openDataProvenanceSchema = z.union([
  z.string().trim().min(1).max(OPEN_DATA_MAX_PROVENANCE_VALUE_LENGTH),
  z
    .record(
      z.string(),
      z.string().trim().min(1).max(OPEN_DATA_MAX_PROVENANCE_VALUE_LENGTH),
    )
    .refine(
      (value) => {
        const entries = Object.entries(value);
        return (
          entries.length > 0 &&
          entries.length <= OPEN_DATA_MAX_PROVENANCE_ENTRIES &&
          entries.every(([key]) => key.length > 0 && key.length <= 100)
        );
      },
      { message: "provenance must contain between 1 and 20 bounded entries" },
    ),
]);
export type OpenDataProvenance = z.infer<typeof openDataProvenanceSchema>;

export const openDataDistributionFormatsSchema = z
  .array(openDataDistributionFormatSchema)
  .min(1)
  .max(OPEN_DATA_MAX_DISTRIBUTION_FORMATS)
  .refine(
    (formats) => new Set(formats).size === formats.length,
    { message: "formats must be unique" },
  );
export type OpenDataDistributionFormats = z.infer<
  typeof openDataDistributionFormatsSchema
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
  keywords: openDataKeywordsSchema.default([]),
  categories: openDataCategoriesSchema.default([]),
  publisher: openDataPublisherSchema.nullable().default(null),
  contact: openDataContactSchema.nullable().default(null),
  spatialCoverage: openDataBboxSchema.nullable().default(null),
  temporalCoverage: openDataTemporalCoverageSchema.nullable().default(null),
  licence: openDataLicenceSchema,
  updateFrequency: openDataUpdateFrequencySchema,
  formats: openDataDistributionFormatsSchema.default(["geojson"]),
  /** @deprecated Use formats; retained for existing staff clients. */
  format: openDataDistributionFormatSchema.optional(),
  publicationDate: z.string().datetime().nullable().default(null),
  modificationDate: z.string().datetime().nullable().default(null),
  provenance: openDataProvenanceSchema.nullable().default(null),
  allowedProperties: openDataPropertyAllowlistSchema,
});
export type OpenDataDatasetInput = z.input<typeof openDataDatasetInputSchema>;

/** Update fields deliberately omit defaults so a partial PATCH cannot reset metadata. */
export const openDataDatasetUpdateSchema = z.object({
  slug: openDataDatasetInputSchema.shape.slug.optional(),
  title: openDataDatasetInputSchema.shape.title.optional(),
  description: openDataDatasetInputSchema.shape.description.optional(),
  layerId: openDataDatasetInputSchema.shape.layerId.optional(),
  keywords: openDataKeywordsSchema.optional(),
  categories: openDataCategoriesSchema.optional(),
  publisher: openDataPublisherSchema.nullable().optional(),
  contact: openDataContactSchema.nullable().optional(),
  spatialCoverage: openDataBboxSchema.nullable().optional(),
  temporalCoverage: openDataTemporalCoverageSchema.nullable().optional(),
  licence: openDataLicenceSchema.optional(),
  updateFrequency: openDataUpdateFrequencySchema.optional(),
  formats: openDataDistributionFormatsSchema.optional(),
  format: openDataDistributionFormatSchema.optional(),
  publicationDate: z.string().datetime().nullable().optional(),
  modificationDate: z.string().datetime().nullable().optional(),
  provenance: openDataProvenanceSchema.nullable().optional(),
  allowedProperties: openDataPropertyAllowlistSchema.optional(),
});
export type OpenDataDatasetUpdateInput = z.input<
  typeof openDataDatasetUpdateSchema
>;

export const openDataDatasetSchema = openDataDatasetInputSchema.extend({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  description: z.string().nullable().default(null),
  format: openDataDistributionFormatSchema.default("geojson"),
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

/**
 * Public metadata is an explicit allowlist of fields. Contact details,
 * provenance, tenant/source identifiers and the property allowlist stay staff-only.
 */
export const openDataPublicDatasetSchema = openDataDatasetSchema.pick({
  id: true,
  slug: true,
  title: true,
  description: true,
  keywords: true,
  categories: true,
  publisher: true,
  spatialCoverage: true,
  temporalCoverage: true,
  licence: true,
  updateFrequency: true,
  formats: true,
  format: true,
  publicationDate: true,
  modificationDate: true,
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

export const openDataFeatureQuerySchema = z.object({
  bbox: openDataBboxSchema.optional(),
  limit: z.coerce.number().int().min(1).max(OPEN_DATA_MAX_LIST_LIMIT).default(
    OPEN_DATA_DEFAULT_LIST_LIMIT,
  ),
  offset: z.coerce.number().int().nonnegative().default(0),
});
export type OpenDataFeatureQuery = z.infer<typeof openDataFeatureQuerySchema>;

/**
 * Anonymous public catalogue list filters. Pagination is bounded exactly like
 * the staff listing; `category` and `keyword` match dataset metadata entries.
 */
export const openDataPublicListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  category: z
    .string()
    .trim()
    .min(1)
    .max(OPEN_DATA_MAX_METADATA_ITEM_LENGTH)
    .optional(),
  keyword: z
    .string()
    .trim()
    .min(1)
    .max(OPEN_DATA_MAX_METADATA_ITEM_LENGTH)
    .optional(),
  limit: z.coerce.number().int().min(1).max(OPEN_DATA_MAX_LIST_LIMIT).default(
    OPEN_DATA_DEFAULT_LIST_LIMIT,
  ),
  offset: z.coerce.number().int().nonnegative().default(0),
});
export type OpenDataPublicListQuery = z.infer<
  typeof openDataPublicListQuerySchema
>;

const RFC3339_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const RFC3339_DATETIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

function isValidRfc3339(value: string): boolean {
  if (RFC3339_DATE_PATTERN.test(value)) {
    // Reject impossible calendar dates such as 2024-02-30 or 2024-13-01.
    const parsed = Date.parse(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(parsed) &&
      new Date(parsed).toISOString().slice(0, 10) === value
    );
  }
  if (RFC3339_DATETIME_PATTERN.test(value)) {
    return !Number.isNaN(Date.parse(value));
  }
  return false;
}

function toInstant(value: string, endOfDay: boolean): number {
  const iso =
    value.length === 10 ? `${value}T${endOfDay ? "23:59:59" : "00:00:00"}Z` : value;
  return Date.parse(iso);
}

/**
 * OGC API datetime parameter: an RFC 3339 instant (date or date-time) or an
 * interval `start/end` where either end may be empty (open interval).
 */
export function isValidOgcDatetime(value: string): boolean {
  if (value.includes("/")) {
    const parts = value.split("/");
    if (parts.length !== 2) return false;
    const [start, end] = parts;
    if (!start && !end) return false;
    if (start && !isValidRfc3339(start)) return false;
    if (end && !isValidRfc3339(end)) return false;
    if (start && end) {
      const startMs = toInstant(start, false);
      const endMs = toInstant(end, true);
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) {
        return false;
      }
    }
    return true;
  }
  return isValidRfc3339(value);
}

export const openDataDatetimeSchema = z
  .string()
  .max(100)
  .refine(isValidOgcDatetime, { message: "Invalid datetime" });
export type OpenDataDatetime = z.infer<typeof openDataDatetimeSchema>;

/**
 * OGC API - Features style collection items query. `bbox` uses the CRS84
 * comma-separated form `minLon,minLat,maxLon,maxLat` (WGS84 lon/lat order);
 * `datetime` follows the OGC Core datetime parameter semantics.
 */
export const openDataPublicItemsQuerySchema = z.object({
  bbox: bboxSchema.optional(),
  datetime: openDataDatetimeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(OPEN_DATA_MAX_LIST_LIMIT).default(
    OPEN_DATA_DEFAULT_LIST_LIMIT,
  ),
  offset: z.coerce.number().int().nonnegative().default(0),
});
export type OpenDataPublicItemsQuery = z.infer<
  typeof openDataPublicItemsQuerySchema
>;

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

/**
 * Generic, bounded failure summaries are safe to store and to project into a
 * public status response. Database and storage error messages never belong in
 * this projection.
 */
export const OPEN_DATA_EXPORT_FAILURE_SUMMARIES = {
  generic: "Export failed",
  storage: "Export storage is temporarily unavailable",
  database: "Export database is temporarily unavailable",
  delivery: "Export delivery limit exceeded",
  processing: "Export processing failed",
} as const;
export const OPEN_DATA_EXPORT_FAILURE_SUMMARY_VALUES = [
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES.generic,
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES.storage,
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES.database,
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES.delivery,
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing,
] as const;
export type OpenDataExportFailureSummary =
  (typeof OPEN_DATA_EXPORT_FAILURE_SUMMARY_VALUES)[number];

/** Object keys are derived from authoritative tenant and export identifiers. */
export function openDataExportObjectKey(
  tenantId: string,
  exportId: string,
  format: OpenDataDistributionFormat = "geojson",
): string {
  return `${tenantId}/open-data/exports/${exportId}.${format}`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text =
    typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** CSV header row for an export over the dataset's allowlisted properties. */
export function openDataCsvHeader(propertyNames: readonly string[]): string {
  return ["id", ...propertyNames, "geometry"].map(csvCell).join(",");
}

/** One CSV data row; geometry travels as compact GeoJSON text. */
export function openDataFeatureToCsvRow(
  feature: {
    id: string | number;
    geometry: unknown;
    properties: Record<string, unknown>;
  },
  propertyNames: readonly string[],
): string {
  return [
    csvCell(feature.id),
    ...propertyNames.map((name) => csvCell(feature.properties[name])),
    csvCell(feature.geometry),
  ].join(",");
}

/** Serializes already-projected features to CSV over the given columns. */
export function openDataFeaturesToCsv(
  features: readonly {
    id: string | number;
    geometry: unknown;
    properties: Record<string, unknown>;
  }[],
  propertyNames: readonly string[],
): string {
  const lines = [openDataCsvHeader(propertyNames)];
  for (const feature of features) {
    lines.push(openDataFeatureToCsvRow(feature, propertyNames));
  }
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Shared public feature-property projection. In particular, define properties
 * explicitly so an allowlisted name such as `__proto__` cannot mutate a
 * prototype while raw properties are being copied.
 */
export function projectOpenDataPublicProperties(
  properties: Record<string, unknown> | null | undefined,
  allowedProperties: readonly string[],
): Record<string, unknown> {
  if (!properties) return {};
  const projected: Record<string, unknown> = {};
  for (const name of allowedProperties) {
    if (Object.prototype.hasOwnProperty.call(properties, name)) {
      Object.defineProperty(projected, name, {
        value: properties[name],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return projected;
}

/**
 * Public export status deliberately has a different shape from the internal
 * job row. Tenant identifiers, dataset identifiers, storage keys and arbitrary
 * database error text are not part of this contract.
 */
export const openDataPublicExportSchema = z.object({
  id: z.string().uuid(),
  status: openDataExportStateSchema,
  format: openDataDistributionFormatSchema.default("geojson"),
  featureCount: z.number().int().nonnegative().nullable(),
  bytes: z.number().int().nonnegative().nullable(),
  errorSummary: z
    .enum(OPEN_DATA_EXPORT_FAILURE_SUMMARY_VALUES)
    .nullable(),
  downloadUrl: z.string().url().nullable(),
  createdAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
});
export type OpenDataPublicExport = z.infer<
  typeof openDataPublicExportSchema
>;

/** The queued start response adds only a host-scoped status link. */
export const openDataPublicExportStatusResponseSchema =
  openDataPublicExportSchema.extend({
    statusUrl: z.string().url().optional(),
  });
export type OpenDataPublicExportStatusResponse = z.infer<
  typeof openDataPublicExportStatusResponseSchema
>;

/** Resource-name aliases for callers that model the row as an export job. */
export const openDataPublicExportJobSchema = openDataPublicExportSchema;
export type OpenDataPublicExportJob = OpenDataPublicExport;
