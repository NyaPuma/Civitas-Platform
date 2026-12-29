import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import {
  connectRedis,
  createAccessTokenSigner,
  createQuotaBackend,
  createServiceApp,
  createTokenVerifier,
  type AccessTokenSigner,
  type TokenVerifier,
} from "@civitas/service-kit";
import type { IdentityConfig } from "./config.ts";
import { TenantRegistry, type RedisClient } from "./tenant-registry.ts";
import { registerAuthRoutes } from "./routes/auth.ts";
import { registerPlatformRoutes } from "./routes/platform.ts";
import { registerMfaRoutes } from "./routes/mfa.ts";
import { registerAccountRoutes } from "./routes/account.ts";
import { registerPrivacyRoutes } from "./routes/privacy.ts";
import { registerApiClientRoutes } from "./routes/api-clients.ts";
import { registerInternalRoutes } from "./routes/internal.ts";
import { registerMemberRoutes } from "./routes/members.ts";
import { registerTenantProfileRoutes } from "./routes/tenant-profile.ts";
import { registerTenantBrandingRoutes } from "./routes/tenant-branding.ts";

export interface IdentityAppOptions {
  config: IdentityConfig;
  databaseUrl?: string;
  redisUrl?: string | null;
  logLevel?: string;
}

export interface IdentityApp {
  app: FastifyInstance;
  pool: Pool;
  redis: RedisClient | null;
  registry: TenantRegistry;
  signAccessToken: AccessTokenSigner;
  verifyToken: TokenVerifier;
}

export async function buildIdentityApp(
  options: IdentityAppOptions,
): Promise<IdentityApp> {
  const { config } = options;
  const pool = createPool({
    connectionString: options.databaseUrl ?? config.databaseUrl,
    applicationName: "civitas-identity",
  });
  const redis =
    options.redisUrl === null
      ? null
      : await connectRedis(options.redisUrl ?? config.redisUrl);
  const registry = new TenantRegistry(pool, redis);
  const signAccessToken = await createAccessTokenSigner(
    config.privateKeyBase64,
    config.accessTtlSeconds,
  );
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const tenantQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.rateLimitPerMinute,
    scope: "identity",
  });

  const { app } = await createServiceApp({
    service: "identity",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    tenantQuota,
    verifyToken,
    quotaExemptRoutes: ["/auth/me"],
    readinessChecks: [
      { name: "postgres", check: async () => void (await pool.query("SELECT 1")) },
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

  registerAuthRoutes(app, {
    pool,
    registry,
    signAccessToken,
    verifyToken,
    config,
  });
  const invalidateHosts = redis
    ? async (domains: string[]) => {
        if (domains.length > 0) {
          await redis.del(domains.map((domain) => `host:${domain}`));
        }
      }
    : undefined;
  registerPlatformRoutes(app, {
    pool,
    verifyToken,
    invalidateHosts,
  });
  registerInternalRoutes(app, {
    registry,
    pool,
    trustProxy: config.trustProxy,
  });
  registerMemberRoutes(app, { pool, verifyToken });
  registerTenantProfileRoutes(app, { pool, verifyToken, invalidateHosts });
  registerTenantBrandingRoutes(app, { pool, verifyToken, invalidateHosts });
  registerMfaRoutes(app, { pool, signAccessToken, verifyToken, config });
  registerAccountRoutes(app, { pool, verifyToken, config });
  registerPrivacyRoutes(app, { pool, verifyToken });
  registerApiClientRoutes(app, { pool, verifyToken, signAccessToken, config });

  return {
    app,
    pool,
    redis,
    registry,
    signAccessToken,
    verifyToken,
  };
}
