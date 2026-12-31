import path from "node:path";
import { tmpdir } from "node:os";
import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";
import type { StorageConfig } from "@civitas/object-storage";

export interface GeospatialConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  publicKeyBase64: string;
  uploadDir: string;
  maxImportBytes: number;
  trustProxy: boolean;
  rateLimitPerMinute: number;
  /** Unauthenticated per-tenant quota for the public open data catalogue. */
  publicRateLimitPerMinute: number;
  /** Unauthenticated per-client quota for the public open data catalogue. */
  publicClientRateLimitPerMinute: number;
  /** GTFS-RT JSON endpoint passthrough; empty disables realtime (503). */
  gtfsRtUrl?: string;
  /**
   * Hard cap of published datasets for the complete OGC collections and DCAT
   * catalog representations. Those standards define no pagination semantics,
   * so exceeding the cap returns a documented bounded error instead of an
   * unbounded or silently truncated representation.
   */
  publicCatalogueMaxDatasets: number;
  tenantConcurrencyLimit: number;
  tenantQueueLimit: number;
  identityUrl: string;
  /** Null when S3 is not configured; synchronous public reads still work. */
  storage?: StorageConfig | null;
  openDataExportMaxFeatures?: number;
  openDataExportMaxBytes?: number;
  openDataExportSignedUrlTtlSeconds?: number;
}

function optionalStorageConfig(): StorageConfig | null {
  const names = [
    "S3_ENDPOINT",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
    "S3_BUCKET",
  ];
  if (!names.some((name) => process.env[name])) return null;
  const endpoint = requireEnv("S3_ENDPOINT");
  return {
    endpoint,
    publicEndpoint: env("S3_PUBLIC_ENDPOINT", endpoint),
    region: env("S3_REGION", "us-east-1"),
    accessKeyId: requireEnv("S3_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY"),
    bucket: requireEnv("S3_BUCKET"),
    forcePathStyle: envBool("S3_FORCE_PATH_STYLE", true),
  };
}

export function loadGeospatialConfig(): GeospatialConfig {
  return {
    port: envInt("PORT", 4005),
    databaseUrl: requireEnv("GEOSPATIAL_DATABASE_URL"),
    redisUrl: env("REDIS_URL", "redis://127.0.0.1:6379"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    // Shared with the worker: must be an absolute path in every deployment.
    uploadDir: env("UPLOAD_DIR", path.join(tmpdir(), "civitas-uploads")),
    maxImportBytes: envInt("MAX_IMPORT_BYTES", 50 * 1024 * 1024),
    trustProxy: envBool("TRUST_PROXY", false),
    rateLimitPerMinute: envInt("RATE_LIMIT_HTTP_PER_MINUTE", 600),
    gtfsRtUrl: env("GTFS_RT_URL", ""),
    // The per-tenant public budget must cover ordinary catalogue browsing
    // (SSR + search/pagination per visitor) across a whole municipality:
    // 120/min exhausted under a handful of concurrent citizens and surfaced
    // as catalogue "unavailable". 600/min matches the authenticated budget;
    // the tighter per-client budget still stops single-source scraping.
    publicRateLimitPerMinute: envInt("PUBLIC_RATE_LIMIT_PER_MINUTE", 600),
    publicClientRateLimitPerMinute: envInt(
      "PUBLIC_CLIENT_RATE_LIMIT_PER_MINUTE",
      120,
    ),
    publicCatalogueMaxDatasets: envInt("PUBLIC_CATALOGUE_MAX_DATASETS", 100),
    tenantConcurrencyLimit: envInt("TENANT_CONCURRENCY_LIMIT", 2),
    tenantQueueLimit: envInt("TENANT_QUEUE_LIMIT", 20),
    identityUrl: env("IDENTITY_URL", "http://127.0.0.1:4001"),
    storage: optionalStorageConfig(),
    openDataExportMaxFeatures: envInt("OPEN_DATA_EXPORT_MAX_FEATURES", 100),
    openDataExportMaxBytes: envInt(
      "OPEN_DATA_EXPORT_MAX_BYTES",
      1024 * 1024,
    ),
    openDataExportSignedUrlTtlSeconds: envInt(
      "OPEN_DATA_EXPORT_SIGNED_URL_TTL_SECONDS",
      300,
    ),
  };
}
