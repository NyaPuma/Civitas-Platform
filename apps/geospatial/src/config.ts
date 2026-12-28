import path from "node:path";
import { tmpdir } from "node:os";
import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";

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
    publicRateLimitPerMinute: envInt("PUBLIC_RATE_LIMIT_PER_MINUTE", 120),
    publicClientRateLimitPerMinute: envInt(
      "PUBLIC_CLIENT_RATE_LIMIT_PER_MINUTE",
      60,
    ),
    publicCatalogueMaxDatasets: envInt("PUBLIC_CATALOGUE_MAX_DATASETS", 100),
    tenantConcurrencyLimit: envInt("TENANT_CONCURRENCY_LIMIT", 2),
    tenantQueueLimit: envInt("TENANT_QUEUE_LIMIT", 20),
    identityUrl: env("IDENTITY_URL", "http://127.0.0.1:4001"),
  };
}
