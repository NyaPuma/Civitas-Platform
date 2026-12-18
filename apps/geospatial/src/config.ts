import path from "node:path";
import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";

export interface GeospatialConfig {
  port: number;
  databaseUrl: string;
  publicKeyBase64: string;
  uploadDir: string;
  maxImportBytes: number;
  trustProxy: boolean;
}

export function loadGeospatialConfig(): GeospatialConfig {
  return {
    port: envInt("PORT", 4005),
    databaseUrl: requireEnv("GEOSPATIAL_DATABASE_URL"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    uploadDir: env("UPLOAD_DIR", path.resolve(process.cwd(), ".uploads")),
    maxImportBytes: envInt("MAX_IMPORT_BYTES", 50 * 1024 * 1024),
    trustProxy: envBool("TRUST_PROXY", false),
  };
}
