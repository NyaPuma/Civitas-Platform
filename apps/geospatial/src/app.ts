import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import {
  createServiceApp,
  createTokenVerifier,
  type TokenVerifier,
} from "@civitas/service-kit";
import type { GeospatialConfig } from "./config.ts";
import { registerLayerRoutes } from "./routes/layers.ts";
import { registerImportRoutes } from "./routes/imports.ts";

export interface GeospatialAppOptions {
  config: GeospatialConfig;
  databaseUrl?: string;
  uploadDir?: string;
  logLevel?: string;
}

export interface GeospatialApp {
  app: FastifyInstance;
  pool: Pool;
  verifyToken: TokenVerifier;
}

export async function buildGeospatialApp(
  options: GeospatialAppOptions,
): Promise<GeospatialApp> {
  const { config } = options;
  const pool = createPool({
    connectionString: options.databaseUrl ?? config.databaseUrl,
    applicationName: "civitas-geospatial",
  });
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const { app } = await createServiceApp({
    service: "geospatial",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    readinessChecks: [
      {
        name: "postgres",
        check: async () => void (await pool.query("SELECT 1")),
      },
    ],
    onShutdown: [
      async () => {
        await pool.end();
      },
    ],
  });

  app.addContentTypeParser(
    "application/x-ndjson",
    (_request, payload, done) => {
      done(null, payload);
    },
  );

  registerLayerRoutes(app, { pool, verifyToken });
  registerImportRoutes(app, {
    pool,
    verifyToken,
    importConfig: {
      uploadDir: options.uploadDir ?? config.uploadDir,
      maxImportBytes: config.maxImportBytes,
    },
  });

  return { app, pool, verifyToken };
}
