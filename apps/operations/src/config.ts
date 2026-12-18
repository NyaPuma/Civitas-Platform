import { envBool, envInt, requireEnv } from "@civitas/service-kit";

export interface OperationsConfig {
  port: number;
  databaseUrl: string;
  publicKeyBase64: string;
  trustProxy: boolean;
}

export function loadOperationsConfig(): OperationsConfig {
  return {
    port: envInt("PORT", 4002),
    databaseUrl: requireEnv("OPERATIONS_DATABASE_URL"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    trustProxy: envBool("TRUST_PROXY", false),
  };
}
