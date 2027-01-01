import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import { createStorage, type Storage } from "@civitas/object-storage";
import {
  connectRedis,
  createServiceApp,
  createTokenVerifier,
  requirePrincipal,
} from "@civitas/service-kit";
import { realtimeChannel } from "@civitas/tenancy";
import type { RealtimeNotification } from "@civitas/contracts";
import type { WorkerConfig } from "./config.ts";
import {
  connectNats,
  ensureEventInfrastructure,
  publishEvent,
  startAuditConsumerLoop,
} from "./nats.ts";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { startOutboxRelay } from "./outbox-relay.ts";
import { projectEvent } from "./audit-consumer.ts";
import { startImportConsumerLoop } from "./geospatial-import.ts";
import { startOpenDataExportConsumerLoop } from "./open-data-export.ts";
import {
  createTerritorialAnalysisMetrics,
  startTerritorialScheduler,
  startTerritorialWakeConsumer,
  territorialSchedulerConfig,
} from "./territorial-analysis.ts";
import { auditQuerySchema, listAuditEvents } from "./audit-read.ts";
import { startParticipationRetentionLoop } from "./participation-retention.ts";
import {
  startNotificationConsumerLoop,
  startWebhookConsumerLoop,
} from "./notifications.ts";

export interface WorkerAppOptions {
  config: WorkerConfig;
  auditDatabaseUrl?: string;
  relayDatabaseUrl?: string;
  geospatialDatabaseUrl?: string;
  geospatialRelayDatabaseUrl?: string;
  geospatialSchedulerDatabaseUrl?: string;
  documentsRelayDatabaseUrl?: string;
  participationRelayDatabaseUrl?: string;
  participationDatabaseUrl?: string;
  operationsDatabaseUrl?: string;
  redisUrl?: string;
  natsUrl?: string;
  logLevel?: string;
  storage?: Storage | null;
}

export interface WorkerApp {
  app: FastifyInstance;
  auditPool: Pool;
  relayPool: Pool;
  geospatialPool: Pool;
  storage: Storage | null;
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
  const geospatialPool = createPool({
    connectionString:
      options.geospatialDatabaseUrl ?? config.geospatialDatabaseUrl,
    applicationName: "civitas-worker-geospatial",
    max: 10,
  });
  const geospatialRelayPool = createPool({
    connectionString:
      options.geospatialRelayDatabaseUrl ?? config.geospatialRelayDatabaseUrl,
    applicationName: "civitas-worker-geospatial-relay",
    max: 3,
  });
  const documentsRelayPool = createPool({
    connectionString:
      options.documentsRelayDatabaseUrl ?? config.documentsRelayDatabaseUrl,
    applicationName: "civitas-worker-documents-relay",
    max: 3,
  });
  const participationRelayPool = createPool({
    connectionString:
      options.participationRelayDatabaseUrl ??
      config.participationRelayDatabaseUrl,
    applicationName: "civitas-worker-participation-relay",
    max: 3,
  });
  const participationPool = createPool({
    connectionString:
      options.participationDatabaseUrl ?? config.participationDatabaseUrl,
    applicationName: "civitas-worker-participation-retention",
    max: 3,
  });
  const schedulerPool = createPool({
    connectionString:
      options.geospatialSchedulerDatabaseUrl ??
      config.geospatialSchedulerDatabaseUrl,
    applicationName: "civitas-worker-territorial-scheduler",
    max: 4,
  });
  const storage =
    options.storage !== undefined
      ? options.storage
      : config.storage
        ? createStorage(config.storage)
        : null;
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const redis = await connectRedis(options.redisUrl ?? config.redisUrl);
  if (!redis) throw new Error("Worker requires Redis for realtime fan-out");
  const nc = await connectNats(options.natsUrl ?? config.natsUrl);
  const {
    js,
    auditConsumer,
    importConsumer,
    territorialConsumer,
    exportConsumer,
    notificationConsumer,
    webhookConsumer,
  } = await ensureEventInfrastructure(nc);
  const operationsUrl =
    options.operationsDatabaseUrl ?? config.operationsDatabaseUrl;
  const operationsPool = operationsUrl
    ? createPool({
        connectionString: operationsUrl,
        applicationName: "civitas-worker-notifications",
        max: 4,
      })
    : null;

  const { app, metrics } = await createServiceApp({
    service: "worker",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    readinessChecks: [
      {
        name: "postgres",
        check: async () => void (await auditPool.query("SELECT 1")),
      },
      {
        name: "geospatial-postgres",
        check: async () => void (await geospatialPool.query("SELECT 1")),
      },
      {
        name: "nats",
        check: async () => {
          if (nc.isClosed()) throw new Error("NATS connection is closed");
        },
      },
      {
        name: "territorial-consumer",
        check: async () => {
          await territorialConsumer.info();
        },
      },
      {
        name: "territorial-scheduler",
        check: async () => {
          await schedulerPool.query(
            "SELECT count(*) FROM territorial_analysis_queue",
          );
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

  const publishRealtime = async (
    tenantId: string,
    notification: RealtimeNotification,
  ) => {
    await redis.publish(realtimeChannel(tenantId), JSON.stringify(notification));
  };

  app.get("/audit-events", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      verifyToken,
      "admin:manage",
    );
    const query = auditQuerySchema.parse(request.query);
    return reply.code(200).send(await listAuditEvents(auditPool, context, query));
  });

  const auditRelay = startOutboxRelay({
    relayPool,
    publish: (event) => publishEvent(js, event),
    logger: app.log,
    intervalMs: config.relayIntervalMs,
  });
  const geospatialRelay = startOutboxRelay({
    relayPool: geospatialRelayPool,
    publish: (event) => publishEvent(js, event),
    logger: app.log,
    intervalMs: config.relayIntervalMs,
  });
  const documentsRelay = startOutboxRelay({
    relayPool: documentsRelayPool,
    publish: (event) => publishEvent(js, event),
    logger: app.log,
    intervalMs: config.relayIntervalMs,
  });
  const participationRelay = startOutboxRelay({
    relayPool: participationRelayPool,
    publish: (event) => publishEvent(js, event),
    logger: app.log,
    intervalMs: config.relayIntervalMs,
  });
  const participationRetentionLoop = startParticipationRetentionLoop({
    pool: participationPool,
    retentionDays: config.participationReceiptsRetentionDays,
    intervalMs: config.participationRetentionIntervalMs,
    logger: app.log,
  });
  const auditLoop = startAuditConsumerLoop({
    js,
    consumer: auditConsumer,
    deps: { auditPool, publishRealtime, logger: app.log },
  });
  const importLoop = startImportConsumerLoop({
    js,
    consumer: importConsumer,
    deps: { geospatialPool, publishRealtime, logger: app.log },
  });
  const exportLoop = startOpenDataExportConsumerLoop({
    js,
    consumer: exportConsumer,
    deps: {
      geospatialPool,
      storage,
      logger: app.log,
      batchSize: config.openDataExportBatchSize,
      maxFeatures: config.openDataExportMaxFeatures,
      maxBytes: config.openDataExportMaxBytes,
    },
  });
  const notificationLoop = operationsPool
    ? startNotificationConsumerLoop({
        consumer: notificationConsumer,
        pool: operationsPool,
        deps: {
          gatewayUrl: config.notificationsGatewayUrl || undefined,
          gatewaySecret: config.notificationsGatewaySecret || undefined,
          fieldEncryptionKeyBase64: config.fieldEncryptionKeyBase64 || undefined,
        },
        logger: app.log,
      })
    : null;
  const webhookLoop = operationsPool
    ? startWebhookConsumerLoop({
        consumer: webhookConsumer,
        pool: operationsPool,
        deps: {
          fieldEncryptionKeyBase64: config.fieldEncryptionKeyBase64 || undefined,
        },
        logger: app.log,
      })
    : null;
  const territorialMetrics = createTerritorialAnalysisMetrics(metrics);
  const territorialScheduler = startTerritorialScheduler({
    schedulerPool,
    geospatialPool,
    publishRealtime,
    logger: app.log,
    metrics: territorialMetrics,
    config: territorialSchedulerConfig(),
    owner: `worker-${hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`,
  });
  territorialScheduler.start();
  const territorialLoop = startTerritorialWakeConsumer({
    js,
    consumer: territorialConsumer,
    deps: {
      geospatialPool,
      publishRealtime,
      logger: app.log,
      metrics: territorialMetrics,
    },
    onWake: territorialScheduler.wake,
  });

  app.addHook("onClose", async () => {
    await auditRelay.stop();
    await geospatialRelay.stop();
    await documentsRelay.stop();
    await participationRelay.stop();
    await participationRetentionLoop.stop();
    await auditLoop.stop();
    await importLoop.stop();
    await exportLoop.stop();
    await territorialLoop.stop();
    await notificationLoop?.stop();
    await webhookLoop?.stop();
    await territorialScheduler.stop();
    await nc.drain();
    if (redis.isOpen) await redis.quit();
    await auditPool.end();
    await relayPool.end();
    await geospatialPool.end();
    await geospatialRelayPool.end();
    await documentsRelayPool.end();
    await participationRelayPool.end();
    await participationPool.end();
    await schedulerPool.end();
    await operationsPool?.end();
    storage?.internal?.destroy?.();
    storage?.signing?.destroy?.();
  });

  return { app, auditPool, relayPool, geospatialPool, storage };
}

export { projectEvent };
