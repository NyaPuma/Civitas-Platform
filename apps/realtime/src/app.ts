import type { FastifyInstance } from "fastify";
import {
  connectRedis,
  createServiceApp,
  createTokenVerifier,
} from "@civitas/service-kit";
import type { RealtimeConfig } from "./config.ts";
import {
  createHostResolver,
  type TenantResolver,
} from "./host-resolver.ts";
import { startRealtimeGateway, type Gateway } from "./gateway.ts";

export interface RealtimeAppOptions {
  config: RealtimeConfig;
  redisUrl?: string;
  resolveTenant?: TenantResolver;
  logLevel?: string;
}

export interface RealtimeApp {
  app: FastifyInstance;
  gateway: Gateway;
}

export async function buildRealtimeApp(
  options: RealtimeAppOptions,
): Promise<RealtimeApp> {
  const { config } = options;
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const redis = await connectRedis(options.redisUrl ?? config.redisUrl);
  if (!redis) throw new Error("Realtime gateway requires Redis");

  const { app, metrics } = await createServiceApp({
    service: "realtime",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    readinessChecks: [
      {
        name: "redis",
        check: async () => {
          await redis.ping();
        },
      },
    ],
  });

  const gateway = await startRealtimeGateway({
    server: app.server,
    config,
    verifyToken,
    resolveTenant: options.resolveTenant ?? createHostResolver(config.identityUrl),
    redis,
    metrics,
    logger: app.log,
  });

  app.addHook("onClose", async () => {
    await gateway.close();
    if (redis.isOpen) await redis.quit();
  });

  return { app, gateway };
}
