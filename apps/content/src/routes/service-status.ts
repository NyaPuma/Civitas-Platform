import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  listParamsSchema,
  upsertServiceStatusRequestSchema,
} from "@civitas/contracts";
import { listServiceStatuses, upsertServiceStatus } from "../service-status.ts";
import { listAlertSubscriptions } from "../alert-subscriptions.ts";

export interface ServiceStatusRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerServiceStatusRoutes(
  app: FastifyInstance,
  deps: ServiceStatusRouteDeps,
): void {
  app.get("/service-status", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:read");
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listServiceStatuses(deps.pool, context, params));
  });

  app.put("/service-status", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:write");
    const body = upsertServiceStatusRequestSchema.parse(request.body);
    return reply.code(200).send(await upsertServiceStatus(deps.pool, context, body));
  });

  app.get("/alert-subscriptions", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:read");
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listAlertSubscriptions(deps.pool, context, params));
  });
}
