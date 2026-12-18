import type { FastifyInstance } from "fastify";
import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { createPool, type Pool } from "@civitas/db";
import {
  createServiceApp,
  connectRedis,
  createQuotaBackend,
  createTokenVerifier,
  type TokenVerifier,
} from "@civitas/service-kit";
import { createHostResolver, type TenantResolver } from "@civitas/tenancy";
import type { DocumentsConfig } from "./config.ts";
import { createStorage, ensureBucket, type Storage } from "./storage.ts";
import { registerDocumentRoutes } from "./routes/documents.ts";
import { registerPublicRoutes } from "./routes/public.ts";

export interface DocumentsAppOptions {
  config: DocumentsConfig;
  databaseUrl?: string;
  resolveTenant?: TenantResolver;
  logLevel?: string;
}

export interface DocumentsApp {
  app: FastifyInstance;
  pool: Pool;
  verifyToken: TokenVerifier;
  storage: Storage;
}

export async function buildDocumentsApp(
  options: DocumentsAppOptions,
): Promise<DocumentsApp> {
  const { config } = options;
  const pool = createPool({
    connectionString: options.databaseUrl ?? config.databaseUrl,
    applicationName: "civitas-documents",
  });
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const storage = createStorage(config.storage);
  await ensureBucket(storage);

  const redis = await connectRedis(config.redisUrl);
  const tenantQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.rateLimitPerMinute,
    scope: "documents",
  });
  const { app } = await createServiceApp({
    service: "documents",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    tenantQuota,
    verifyToken,
    readinessChecks: [
      {
        name: "postgres",
        check: async () => void (await pool.query("SELECT 1")),
      },
      {
        name: "object-storage",
        check: async () => {
          await storage.internal.send(
            new HeadBucketCommand({ Bucket: storage.bucket }),
          );
        },
      },
    ],
    onShutdown: [
      async () => {
        await pool.end();
      },
      async () => {
        storage.internal.destroy();
        storage.signing.destroy();
      },
    ],
  });

  // Binary bodies are handled per route; every other content type keeps its parser.
  app.addContentTypeParser("*", (_request, payload, done) => {
    done(null, payload);
  });
  // This service has no JSON/text body routes: document uploads may legitimately
  // use these content types and must stay streams.
  app.addContentTypeParser("text/plain", (_request, payload, done) => {
    done(null, payload);
  });
  app.addContentTypeParser("application/json", (_request, payload, done) => {
    done(null, payload);
  });

  registerDocumentRoutes(app, {
    pool,
    verifyToken,
    storage,
    maxDocumentBytes: config.maxDocumentBytes,
    signedUrlTtlSeconds: config.signedUrlTtlSeconds,
  });

  registerPublicRoutes(app, {
    pool,
    storage,
    resolveTenant: options.resolveTenant ?? createHostResolver(config.identityUrl),
    trustProxy: config.trustProxy,
    signedUrlTtlSeconds: config.signedUrlTtlSeconds,
  });

  return { app, pool, verifyToken, storage };
}
