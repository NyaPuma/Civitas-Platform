import { envBool, envInt, requireEnv } from "@civitas/service-kit";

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
  };
}
