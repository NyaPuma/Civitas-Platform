import { envBool, envInt, envList, requireEnv } from "@civitas/service-kit";

export interface RealtimeConfig {
  port: number;
  redisUrl: string;
  publicKeyBase64: string;
  identityUrl: string;
  allowedOrigins: string[];
  trustProxy: boolean;
  maxConnectionsPerTenant: number;
  maxAnonConnectionsPerTenant: number;
  heartbeatSeconds: number;
}

export function loadRealtimeConfig(): RealtimeConfig {
  return {
    port: envInt("PORT", 4003),
    redisUrl: requireEnv("REDIS_URL"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    identityUrl: requireEnv("IDENTITY_URL"),
    allowedOrigins: envList("REALTIME_ALLOWED_ORIGINS", []),
    trustProxy: envBool("TRUST_PROXY", false),
    maxConnectionsPerTenant: envInt("REALTIME_MAX_CONNECTIONS_PER_TENANT", 50),
    maxAnonConnectionsPerTenant: envInt(
      "REALTIME_ANON_MAX_CONNECTIONS_PER_TENANT",
      200,
    ),
    heartbeatSeconds: envInt("REALTIME_HEARTBEAT_SECONDS", 30),
  };
}
