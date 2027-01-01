import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";
import type { StorageConfig } from "@civitas/object-storage";

export interface OperationsConfig {
  port: number;
  databaseUrl: string;
  publicKeyBase64: string;
  identityUrl: string;
  trustProxy: boolean;
  rateLimitPerMinute: number;
  /** Anonymous citizen reports allowed per tenant+IP per minute (burst cap 5). */
  publicReportRateLimitPerMinute: number;
  /** Anonymous citizen reports allowed per tenant per minute across all IPs. */
  publicReportGlobalRateLimitPerMinute: number;
  /** Acceptance target for a new public report, in hours. */
  publicReportSlaHours: number;
  /** Anonymous tracking lookups allowed per tenant+IP and per tenant. */
  publicTrackRateLimitPerMinute: number;
  redisUrl: string;
  /** AES-256-GCM key for sensitive registers; empty disables them (503). */
  fieldEncryptionKeyBase64?: string;
  /** IPMA open-data base URL; empty disables the weather proxy (honest 503). */
  ipmaBaseUrl?: string;
  /** Object storage for report photos; undefined when S3 is not configured. */
  storage?: StorageConfig;
  /** Max citizen photo upload bytes (after client-side EXIF strip). */
  maxPhotoBytes?: number;
  /** HMAC secret for payment callbacks; empty disables callbacks (503). */
  paymentsCallbackSecret?: string;
  /** Multibanco-style entity (5 digits); empty disables reference creation (503). */
  paymentsMbEntity?: string;
  /** HMAC secret shared with the notification gateway; empty disables callbacks. */
  notificationsGatewaySecret?: string;
}

function loadStorageConfig(): StorageConfig | undefined {
  const endpoint = env("S3_ENDPOINT", "");
  if (!endpoint) return undefined;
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

export function loadOperationsConfig(): OperationsConfig {
  return {
    port: envInt("PORT", 4002),
    databaseUrl: requireEnv("OPERATIONS_DATABASE_URL"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    identityUrl: requireEnv("IDENTITY_URL"),
    trustProxy: envBool("TRUST_PROXY", false),
    rateLimitPerMinute: envInt("RATE_LIMIT_HTTP_PER_MINUTE", 600),
    publicReportRateLimitPerMinute: envInt(
      "PUBLIC_REPORT_RATE_LIMIT_PER_MINUTE",
      10,
    ),
    publicReportGlobalRateLimitPerMinute: envInt(
      "PUBLIC_REPORT_GLOBAL_RATE_LIMIT_PER_MINUTE",
      120,
    ),
    publicReportSlaHours: envInt("PUBLIC_REPORT_SLA_HOURS", 72),
    publicTrackRateLimitPerMinute: envInt(
      "PUBLIC_TRACK_RATE_LIMIT_PER_MINUTE",
      30,
    ),
    redisUrl: env("REDIS_URL", "redis://127.0.0.1:6379"),
    fieldEncryptionKeyBase64: env("FIELD_ENCRYPTION_KEY_BASE64", ""),
    ipmaBaseUrl: env("IPMA_API_BASE_URL", "https://api.ipma.pt"),
    storage: loadStorageConfig(),
    maxPhotoBytes: envInt("MAX_REPORT_PHOTO_BYTES", 5_242_880),
    paymentsCallbackSecret: env("PAYMENTS_CALLBACK_SECRET", ""),
    paymentsMbEntity: env("PAYMENTS_MB_ENTITY", ""),
    notificationsGatewaySecret: env("NOTIFICATIONS_GATEWAY_SECRET", ""),
  };
}
