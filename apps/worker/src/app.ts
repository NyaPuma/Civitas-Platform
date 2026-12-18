import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import { connectRedis, createServiceApp } from "@civitas/service-kit";
import { realtimeChannel } from "@civitas/tenancy";
import type { WorkerConfig } from "./config.ts";
import {
  connectNats,
  ensureEventInfrastructure,
  publishEvent,
  startAuditConsumerLoop,
} from "./nats.ts";
import { startOutboxRelay } from "./outbox-relay.ts";
import { projectEvent } from "./audit-consumer.ts";

export interface WorkerAppOptions {
  config: WorkerConfig;
  auditDatabaseUrl?: string;
  relayDatabaseUrl?: string;
  redisUrl?: string;
  natsUrl?: string;
  logLevel?: string;
}

export interface WorkerApp {
  app: FastifyInstance;
  auditPool: Pool;
  relayPool: Pool;
}

export async function buildWorkerApp(
  options: WorkerAppOptions,
): Promise<WorkerApp> {
  const { config } = options;
  const auditPool = createPool({
    connectionString: options.auditDatabaseUrl ?? config.auditDatabaseUrl,
    applicationName: "civitas-worker-audit",
    max: 10,
  });
  const relayPool = createPool({
    connectionString: options.relayDatabaseUrl ?? config.relayDatabaseUrl,
    applicationName: "civitas-worker-relay",
    max: 3,
  });
  const redis = await connectRedis(options.redisUrl ?? config.redisUrl);
  if (!redis) throw new Error("Worker requires Redis for realtime fan-out");
  const nc = await connectNats(options.natsUrl ?? config.natsUrl);
  const { js, consumer } = await ensureEventInfrastructure(nc);

  const { app } = await createServiceApp({
    service: "worker",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    readinessChecks: [
      {
        name: "postgres",
        check: async () => void (await auditPool.query("SELECT 1")),
      },
      {
        name: "nats",
        check: async () => {
          if (nc.isClosed()) throw new Error("NATS connection is closed");
        },
      },
      {
        name: "redis",
        check: async () => {
          await redis.ping();
        },
      },
    ],
  });

  const relay = startOutboxRelay({
    relayPool,
    publish: (event) => publishEvent(js, event),
    logger: app.log,
    intervalMs: config.relayIntervalMs,
  });
  const consumerLoop = startAuditConsumerLoop({
    js,
    consumer,
    deps: {
      auditPool,
      publishRealtime: async (tenantId, notification) => {
        await redis.publish(
          realtimeChannel(tenantId),
          JSON.stringify(notification),
        );
      },
      logger: app.log,
    },
  });

  app.addHook("onClose", async () => {
    await relay.stop();
    await consumerLoop.stop();
    await nc.drain();
    if (redis.isOpen) await redis.quit();
    await auditPool.end();
    await relayPool.end();
  });

  return { app, auditPool, relayPool };
}

export { projectEvent };
