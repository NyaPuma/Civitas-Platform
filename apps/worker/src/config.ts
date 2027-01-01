import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";
import type { StorageConfig } from "@civitas/object-storage";

export interface WorkerConfig {
  port: number;
  auditDatabaseUrl: string;
  relayDatabaseUrl: string;
  geospatialDatabaseUrl: string;
  geospatialRelayDatabaseUrl: string;
  geospatialSchedulerDatabaseUrl: string;
  documentsRelayDatabaseUrl: string;
  participationRelayDatabaseUrl: string;
  participationDatabaseUrl: string;
  participationReceiptsRetentionDays: number;
  participationRetentionIntervalMs: number;
  redisUrl: string;
  natsUrl: string;
  trustProxy: boolean;
  relayIntervalMs: number;
  publicKeyBase64: string;
  storage?: StorageConfig | null;
  openDataExportBatchSize?: number;
  openDataExportMaxFeatures?: number;
  openDataExportMaxBytes?: number;
  /** Operations DB for notification/webhook delivery; empty disables both consumers. */
  operationsDatabaseUrl?: string;
  notificationsGatewayUrl?: string;
  notificationsGatewaySecret?: string;
  fieldEncryptionKeyBase64?: string;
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

export function loadWorkerConfig(): WorkerConfig {
  return {
    port: envInt("PORT", 4004),
    auditDatabaseUrl: requireEnv("AUDIT_DATABASE_URL"),
    relayDatabaseUrl: requireEnv("RELAY_DATABASE_URL"),
    geospatialDatabaseUrl: requireEnv("GEOSPATIAL_DATABASE_URL"),
    geospatialRelayDatabaseUrl: requireEnv("GEOSPATIAL_RELAY_DATABASE_URL"),
    geospatialSchedulerDatabaseUrl: requireEnv(
      "GEOSPATIAL_SCHEDULER_DATABASE_URL",
    ),
    documentsRelayDatabaseUrl: requireEnv("DOCUMENTS_RELAY_DATABASE_URL"),
    participationRelayDatabaseUrl: requireEnv(
      "PARTICIPATION_RELAY_DATABASE_URL",
    ),
    participationDatabaseUrl: requireEnv("PARTICIPATION_DATABASE_URL"),
    participationReceiptsRetentionDays: envInt(
      "PARTICIPATION_RECEIPTS_RETENTION_DAYS",
      90,
    ),
    participationRetentionIntervalMs: envInt(
      "PARTICIPATION_RETENTION_INTERVAL_MS",
      86_400_000,
    ),
    redisUrl: requireEnv("REDIS_URL"),
    natsUrl: requireEnv("NATS_URL"),
    trustProxy: envBool("TRUST_PROXY", false),
    relayIntervalMs: envInt("OUTBOX_RELAY_INTERVAL_MS", 500),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    storage: optionalStorageConfig(),
    openDataExportBatchSize: envInt("OPEN_DATA_EXPORT_BATCH_SIZE", 100),
    openDataExportMaxFeatures: envInt(
      "OPEN_DATA_EXPORT_WORKER_MAX_FEATURES",
      100_000,
    ),
    openDataExportMaxBytes: envInt(
      "OPEN_DATA_EXPORT_WORKER_MAX_BYTES",
      100 * 1024 * 1024,
    ),
    operationsDatabaseUrl: env("OPERATIONS_DATABASE_URL", ""),
    notificationsGatewayUrl: env("NOTIFICATIONS_GATEWAY_URL", ""),
    notificationsGatewaySecret: env("NOTIFICATIONS_GATEWAY_SECRET", ""),
    fieldEncryptionKeyBase64: env("FIELD_ENCRYPTION_KEY_BASE64", ""),
  };
}
