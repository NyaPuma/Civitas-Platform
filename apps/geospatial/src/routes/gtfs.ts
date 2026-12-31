import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import {
  BadRequestError,
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import { importGtfsFeed } from "../gtfs.ts";

export interface GtfsRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerGtfsRoutes(app: FastifyInstance, deps: GtfsRouteDeps): void {
  app.addContentTypeParser(
    "application/zip",
    { parseAs: "buffer", bodyLimit: 52_000_000 },
    (_request, body, done) => done(null, body),
  );
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: 52_000_000 },
    (_request, body, done) => done(null, body),
  );

  app.post("/gtfs/import", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:import");
    const body = request.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new BadRequestError("Expected a GTFS ZIP upload");
    }
    const summary = await importGtfsFeed(deps.pool, context.tenantId, context.userId, body);
    return reply.code(201).send(summary);
  });
}
