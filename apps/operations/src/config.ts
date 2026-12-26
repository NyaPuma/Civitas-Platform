import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";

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
  };
}
