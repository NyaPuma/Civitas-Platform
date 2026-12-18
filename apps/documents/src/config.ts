import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";

export interface StorageConfig {
  endpoint: string;
  publicEndpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle: boolean;
}

export interface DocumentsConfig {
  port: number;
  databaseUrl: string;
  publicKeyBase64: string;
  trustProxy: boolean;
  rateLimitPerMinute: number;
  redisUrl: string;
  maxDocumentBytes: number;
  signedUrlTtlSeconds: number;
  identityUrl: string;
  storage: StorageConfig;
}

export function loadDocumentsConfig(): DocumentsConfig {
  const endpoint = requireEnv("S3_ENDPOINT");
  return {
    port: envInt("PORT", 4007),
    databaseUrl: requireEnv("DOCUMENTS_DATABASE_URL"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    trustProxy: envBool("TRUST_PROXY", false),
    rateLimitPerMinute: envInt("RATE_LIMIT_HTTP_PER_MINUTE", 600),
    redisUrl: env("REDIS_URL", "redis://127.0.0.1:6379"),
    maxDocumentBytes: envInt("MAX_DOCUMENT_BYTES", 25 * 1024 * 1024),
    signedUrlTtlSeconds: envInt("SIGNED_URL_TTL_SECONDS", 300),
    identityUrl: env("IDENTITY_URL", "http://127.0.0.1:4001"),
    storage: {
      // The public endpoint is what the browser sees in signed URLs.
      endpoint,
      publicEndpoint: env("S3_PUBLIC_ENDPOINT", endpoint),
      region: env("S3_REGION", "us-east-1"),
      accessKeyId: requireEnv("S3_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY"),
      bucket: requireEnv("S3_BUCKET"),
      forcePathStyle: envBool("S3_FORCE_PATH_STYLE", true),
    },
  };
}
