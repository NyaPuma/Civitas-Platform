import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  createNoticeRequestSchema,
  listParamsSchema,
  updateNoticeRequestSchema,
} from "@civitas/contracts";
import {
  createNotice,
  listNotices,
  updateNotice,
} from "../notices.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface NoticeRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerNoticeRoutes(
  app: FastifyInstance,
  deps: NoticeRouteDeps,
): void {
  app.get("/notices", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:read",
    );
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listNotices(deps.pool, context, params));
  });

  app.post("/notices", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const body = createNoticeRequestSchema.parse(request.body);
    return reply.code(201).send(await createNotice(deps.pool, context, body));
  });

  app.patch("/notices/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateNoticeRequestSchema.parse(request.body);
    return reply.code(200).send(await updateNotice(deps.pool, context, id, body));
  });
}
