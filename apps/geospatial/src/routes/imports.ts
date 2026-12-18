import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Readable } from "node:stream";
import type { Pool } from "@civitas/db";
import {
  BadRequestError,
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import { createImport, getImportJob, type ImportConfig } from "../imports.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });
const sourceNameSchema = z.string().trim().min(1).max(200);

export interface ImportRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  importConfig: ImportConfig;
}

export function registerImportRoutes(
  app: FastifyInstance,
  deps: ImportRouteDeps,
): void {
  app.post(
    "/layers/:id/imports",
    { bodyLimit: deps.importConfig.maxImportBytes },
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "layers:import",
      );
      const { id } = idParamsSchema.parse(request.params);
      const sourceName = sourceNameSchema.parse(
        request.headers["x-source-name"] ?? "upload.ndjson",
      );
      const body = request.body as Readable | undefined;
      if (!body || typeof body.pipe !== "function") {
        throw new BadRequestError("Expected an NDJSON request body");
      }
      const job = await createImport(
        deps.pool,
        { ...context, correlationId: request.id },
        deps.importConfig,
        id,
        sourceName,
        body,
      );
      return reply.code(202).send(job);
    },
  );

  app.get("/imports/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply.code(200).send(await getImportJob(deps.pool, context, id));
  });
}
