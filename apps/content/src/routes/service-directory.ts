import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  listParamsSchema,
  upsertServiceDirectoryRequestSchema,
} from "@civitas/contracts";
import {
  listServiceDirectory,
  upsertServiceDirectoryEntry,
} from "../service-directory.ts";

export interface ServiceDirectoryRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerServiceDirectoryRoutes(
  app: FastifyInstance,
  deps: ServiceDirectoryRouteDeps,
): void {
  app.get("/service-directory", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:read");
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listServiceDirectory(deps.pool, context, params));
  });

  app.put("/service-directory", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:write");
    const body = upsertServiceDirectoryRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await upsertServiceDirectoryEntry(deps.pool, context, body));
  });
}
