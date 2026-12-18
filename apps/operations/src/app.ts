import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import {
  createServiceApp,
  connectRedis,
  createQuotaBackend,
  createTokenVerifier,
  type TokenVerifier,
} from "@civitas/service-kit";
import type { OperationsConfig } from "./config.ts";
import { registerIncidentRoutes } from "./routes/incidents.ts";
import { registerResourceRoutes } from "./routes/resources.ts";

export interface OperationsAppOptions {
  config: OperationsConfig;
  databaseUrl?: string;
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
  registerIncidentRoutes(app, { pool, verifyToken });
  registerResourceRoutes(app, { pool, verifyToken });
  return { app, pool, verifyToken };
}
