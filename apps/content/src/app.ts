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
import type { ContentConfig } from "./config.ts";
import { registerNoticeRoutes } from "./routes/notices.ts";
import { registerEventRoutes } from "./routes/events.ts";
import { registerEditorialRoutes } from "./routes/editorial.ts";
import { registerJobRoutes } from "./routes/jobs.ts";
import { registerFaqRoutes } from "./routes/faqs.ts";
import { registerServiceStatusRoutes } from "./routes/service-status.ts";
import { registerServiceDirectoryRoutes } from "./routes/service-directory.ts";
import { registerPublicRoutes } from "./routes/public.ts";

export interface ContentAppOptions {
  config: ContentConfig;
  databaseUrl?: string;
  resolveTenant?: TenantResolver;
  logLevel?: string;
}

export interface ContentApp {
  app: FastifyInstance;
  pool: Pool;
  verifyToken: TokenVerifier;
}

export async function buildContentApp(
  options: ContentAppOptions,
): Promise<ContentApp> {
  const { config } = options;
  const pool = createPool({
    connectionString: options.databaseUrl ?? config.databaseUrl,
    applicationName: "civitas-content",
  });
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const redis = await connectRedis(config.redisUrl);
  const tenantQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.rateLimitPerMinute,
    scope: "content",
  });
  const { app } = await createServiceApp({
    service: "content",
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
    ],
  });

  registerNoticeRoutes(app, { pool, verifyToken });
  registerEventRoutes(app, { pool, verifyToken });
  registerEditorialRoutes(app, { pool, verifyToken });
  registerJobRoutes(app, { pool, verifyToken });
  registerFaqRoutes(app, { pool, verifyToken });
  registerServiceStatusRoutes(app, { pool, verifyToken });
  registerServiceDirectoryRoutes(app, { pool, verifyToken });
  registerPublicRoutes(app, {
    pool,
    resolveTenant: options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
  });

  return { app, pool, verifyToken };
}
