import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import { createStorage, type Storage } from "@civitas/object-storage";
import type { PublicOpenDataExportStatusOptions } from "./open-data-export.ts";
import {
  connectRedis,
  createServiceApp,
  createTenantBulkhead,
  createQuotaBackend,
  createTokenVerifier,
  type TokenVerifier,
} from "@civitas/service-kit";
import type { GeospatialConfig } from "./config.ts";
import { createHostResolver, type TenantResolver } from "@civitas/tenancy";
import { registerLayerRoutes } from "./routes/layers.ts";
import { registerOpenDataRoutes } from "./routes/open-data.ts";
import { registerOpenDataPublicRoutes } from "./routes/open-data-public.ts";
import { OpenDataPublicCache } from "./open-data-cache.ts";
import { registerPublicRoutes } from "./routes/public.ts";
import { registerSupportPointRoutes } from "./routes/support-points.ts";
import { registerBusinessListingRoutes } from "./routes/business-listings.ts";
import { registerRiskRoutes } from "./routes/risks.ts";
import { registerImportRoutes } from "./routes/imports.ts";
import { registerTerritorialRoutes } from "./routes/territorial.ts";
import { registerTerritoryRoutes } from "./routes/territory.ts";
import { registerGtfsRoutes } from "./routes/gtfs.ts";
import { TileCache } from "./tile-cache.ts";

export interface GeospatialAppOptions {
  config: GeospatialConfig;
  databaseUrl?: string;
  uploadDir?: string;
  redisUrl?: string | null;
  resolveTenant?: TenantResolver;
  logLevel?: string;
  /** Null disables only asynchronous storage operations. */
  storage?: Storage | null;
  presignDownload?: PublicOpenDataExportStatusOptions["presignDownload"];
}

export interface GeospatialApp {
  app: FastifyInstance;
  pool: Pool;
  verifyToken: TokenVerifier;
  tileCache: TileCache;
  storage: Storage | null;
}

export async function buildGeospatialApp(
  options: GeospatialAppOptions,
): Promise<GeospatialApp> {
  const { config } = options;
  const pool = createPool({
    connectionString: options.databaseUrl ?? config.databaseUrl,
    applicationName: "civitas-geospatial",
  });
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const storage =
    options.storage !== undefined
      ? options.storage
      : config.storage
        ? createStorage(config.storage)
        : null;
  const redis =
    options.redisUrl === null
      ? null
      : await connectRedis(options.redisUrl ?? config.redisUrl);
  const tenantQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.rateLimitPerMinute,
    scope: "geospatial",
  });
  // Explicit unauthenticated quotas for the public open data catalogue. They
  // are separate from the authenticated tenant quota and degrade to bounded
  // in-process buckets when Redis is unavailable.
  const publicTenantQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicRateLimitPerMinute,
    scope: "open-data-public",
  });
  const publicClientQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicClientRateLimitPerMinute,
    scope: "open-data-public-client",
  });
  const openDataPublicCache = new OpenDataPublicCache(redis);
  const { app, metrics } = await createServiceApp({
    service: "geospatial",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    tenantQuota,
    verifyToken,
    readinessChecks: [
      {
        name: "postgres",
        check: async () => void (await pool.query("SELECT 1")),
      },
      ...(redis
        ? [
            {
              name: "redis",
              check: async () => {
                await redis.ping();
              },
            },
          ]
        : []),
    ],
    onShutdown: [
      async () => {
        await pool.end();
      },
      async () => {
        if (redis?.isOpen) await redis.quit();
      },
      async () => {
        storage?.internal?.destroy?.();
        storage?.signing?.destroy?.();
      },
    ],
  });

  app.addContentTypeParser(
    "application/x-ndjson",
    (_request, payload, done) => {
      done(null, payload);
    },
  );

  const tileCache = new TileCache(redis, metrics);
  const bulkhead = createTenantBulkhead({
    maxPerTenant: config.tenantConcurrencyLimit,
    maxQueuedPerTenant: config.tenantQueueLimit,
  });
  registerLayerRoutes(app, { pool, verifyToken, tileCache, bulkhead });
  registerOpenDataRoutes(app, { pool, verifyToken });
  registerOpenDataPublicRoutes(app, {
    pool,
    resolveTenant:
      options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
    tenantQuota: publicTenantQuota,
    clientQuota: publicClientQuota,
    cache: openDataPublicCache,
    maxCatalogDatasets: config.publicCatalogueMaxDatasets,
    storage,
    presignDownload: options.presignDownload,
    openDataExportMaxFeatures: config.openDataExportMaxFeatures,
    openDataExportMaxBytes: config.openDataExportMaxBytes,
    openDataExportSignedUrlTtlSeconds:
      config.openDataExportSignedUrlTtlSeconds,
  });
  registerSupportPointRoutes(app, { pool, verifyToken });
  registerBusinessListingRoutes(app, { pool, verifyToken });
  registerRiskRoutes(app, { pool, verifyToken });
  registerTerritorialRoutes(app, { pool, verifyToken });
  registerTerritoryRoutes(app, { pool, verifyToken });
  registerGtfsRoutes(app, { pool, verifyToken });
  registerPublicRoutes(app, {
    gtfsRtUrl: config.gtfsRtUrl ?? "",
    pool,
    resolveTenant:
      options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
  });
  registerImportRoutes(app, {
    pool,
    verifyToken,
    importConfig: {
      uploadDir: options.uploadDir ?? config.uploadDir,
      maxImportBytes: config.maxImportBytes,
    },
  });

  return { app, pool, verifyToken, tileCache, storage };
}
