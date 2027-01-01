import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import {
  createServiceApp,
  connectRedis,
  createQuotaBackend,
  createTokenVerifier,
  type TokenVerifier,
} from "@civitas/service-kit";
import { createHostResolver, type TenantResolver } from "@civitas/tenancy";
import type { OperationsConfig } from "./config.ts";
import { registerIncidentRoutes } from "./routes/incidents.ts";
import { registerPublicRoutes } from "./routes/public.ts";
import { registerResourceRoutes } from "./routes/resources.ts";
import { registerCivilProtectionRoutes } from "./routes/civil-protection.ts";
import { registerMobilityEnvironmentRoutes } from "./routes/mobility-environment.ts";
import { registerServicoRoutes } from "./routes/servico.ts";
import { registerVerticalsRoutes } from "./routes/verticals.ts";
import { registerBackofficeRoutes } from "./routes/backoffice.ts";
import { registerNotificationsRoutes } from "./routes/notifications.ts";
import { registerUrbanismoRoutes } from "./routes/urbanismo.ts";
import { createStorage, type Storage } from "@civitas/object-storage";

export interface OperationsAppOptions {
  config: OperationsConfig;
  databaseUrl?: string;
  resolveTenant?: TenantResolver;
  logLevel?: string;
}

export interface OperationsApp {
  app: FastifyInstance;
  pool: Pool;
  verifyToken: TokenVerifier;
}

export async function buildOperationsApp(
  options: OperationsAppOptions,
): Promise<OperationsApp> {
  const { config } = options;
  const pool = createPool({
    connectionString: options.databaseUrl ?? config.databaseUrl,
    applicationName: "civitas-operations",
  });
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const redis = await connectRedis(config.redisUrl);
  const tenantQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.rateLimitPerMinute,
    scope: "operations",
  });
  const publicReportQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicReportRateLimitPerMinute,
    scope: "operations-public-report",
  });
  const publicReportGlobalQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicReportGlobalRateLimitPerMinute,
    scope: "operations-public-report-global",
  });
  const publicTrackQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicTrackRateLimitPerMinute,
    scope: "operations-public-track",
  });
  const publicTrackGlobalQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicTrackRateLimitPerMinute,
    scope: "operations-public-track-global",
  });
  const { app } = await createServiceApp({
    service: "operations",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    tenantQuota,
    verifyToken,
    readinessChecks: [
      { name: "postgres", check: async () => void (await pool.query("SELECT 1")) },
    ],
    onShutdown: [
      async () => {
        await pool.end();
      },
    ],
  });
  const storage: Storage | undefined = config.storage
    ? createStorage(config.storage)
    : undefined;
  registerIncidentRoutes(app, { pool, verifyToken, storage });
  registerResourceRoutes(app, { pool, verifyToken });
  registerCivilProtectionRoutes(app, {
    pool,
    verifyToken,
    fieldEncryptionKeyBase64: config.fieldEncryptionKeyBase64 ?? "",
  });
  const resolveTenantForIngestion =
    options.resolveTenant ?? createHostResolver(config.identityUrl);
  registerMobilityEnvironmentRoutes(app, {
    pool,
    verifyToken,
    resolveTenantForIngestion: async (host) => {
      if (!host) return null;
      try {
        const tenant = await resolveTenantForIngestion(host.split(",")[0]!.trim());
        return tenant && tenant.status === "active" ? tenant : null;
      } catch {
        return null;
      }
    },
  });
  registerServicoRoutes(app, {
    pool,
    verifyToken,
    resolveTenant: options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
    publicReportQuota,
    publicReportGlobalQuota,
    publicTrackQuota,
    publicTrackGlobalQuota,
    publicReportSlaHours: config.publicReportSlaHours,
    paymentsCallbackSecret: config.paymentsCallbackSecret ?? "",
    paymentsMbEntity: config.paymentsMbEntity ?? "",
  });
  registerVerticalsRoutes(app, {
    pool,
    verifyToken,
    resolveTenant: options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
    fieldEncryptionKeyBase64: config.fieldEncryptionKeyBase64 ?? "",
    publicReportQuota,
    publicReportGlobalQuota,
    publicTrackQuota,
    publicTrackGlobalQuota,
  });
  registerBackofficeRoutes(app, {
    pool,
    verifyToken,
    paymentsMbEntity: config.paymentsMbEntity ?? "",
    identityUrl: config.identityUrl,
  });
  registerNotificationsRoutes(app, {
    pool,
    verifyToken,
    fieldEncryptionKeyBase64: config.fieldEncryptionKeyBase64 ?? "",
    notificationsGatewaySecret: config.notificationsGatewaySecret ?? "",
  });
  registerUrbanismoRoutes(app, {
    pool,
    verifyToken,
    resolveTenant: options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
    publicReportQuota,
    publicReportGlobalQuota,
    paymentsMbEntity: config.paymentsMbEntity ?? "",
  });
  registerPublicRoutes(app, {
    pool,
    resolveTenant: options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
    publicReportQuota,
    publicReportGlobalQuota,
    publicReportSlaHours: config.publicReportSlaHours,
    publicTrackQuota,
    publicTrackGlobalQuota,
    storage,
    ipmaBaseUrl: config.ipmaBaseUrl ?? "",
    maxPhotoBytes: config.maxPhotoBytes ?? 5_242_880,
  });
  return { app, pool, verifyToken };
}
