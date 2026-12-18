import {
  env,
  envBool,
  envInt,
  envList,
  requireEnv,
} from "@civitas/service-kit";

export interface IdentityConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  privateKeyBase64: string;
  publicKeyBase64: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  trustProxy: boolean;
  webAllowedOrigins: string[];
}

export function loadIdentityConfig(): IdentityConfig {
  return {
    port: envInt("PORT", 4001),
    databaseUrl: requireEnv("IDENTITY_DATABASE_URL"),
    redisUrl: env("REDIS_URL", "redis://127.0.0.1:6379"),
    privateKeyBase64: requireEnv("AUTH_PRIVATE_KEY_BASE64"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    accessTtlSeconds: envInt("ACCESS_TOKEN_TTL_SECONDS", 900),
    refreshTtlSeconds: envInt("REFRESH_TOKEN_TTL_SECONDS", 43_200),
    trustProxy: envBool("TRUST_PROXY", false),
    webAllowedOrigins: envList("WEB_ALLOWED_ORIGINS", [
      "http://localhost:3000",
    ]),
  };
}
