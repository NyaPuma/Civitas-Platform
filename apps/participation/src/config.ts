import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";

export interface ParticipationConfig {
  port: number;
  databaseUrl: string;
  publicKeyBase64: string;
  identityUrl: string;
  trustProxy: boolean;
  rateLimitPerMinute: number;
  redisUrl: string;
}

export function loadParticipationConfig(): ParticipationConfig {
  return {
    port: envInt("PORT", 4008),
    databaseUrl: requireEnv("PARTICIPATION_DATABASE_URL"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    identityUrl: requireEnv("IDENTITY_URL"),
    trustProxy: envBool("TRUST_PROXY", false),
    rateLimitPerMinute: envInt("RATE_LIMIT_HTTP_PER_MINUTE", 600),
    redisUrl: env("REDIS_URL", "redis://127.0.0.1:6379"),
  };
}
