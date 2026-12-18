import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  authenticateBearer,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  inviteMemberRequestSchema,
  updateMemberRoleRequestSchema,
} from "@civitas/contracts";
import {
  changeMemberRole,
  inviteMember,
  listMembers,
  removeMember,
  requireTenantAdmin,
} from "../members.ts";

const userParamsSchema = z.object({ userId: z.string().uuid() });

export interface MemberRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerMemberRoutes(
  app: FastifyInstance,
  deps: MemberRouteDeps,
): void {
  async function requireAdmin(request: FastifyRequest) {
    const claims = await authenticateBearer(request, deps.verifyToken);
    await requireTenantAdmin(deps.pool, claims);
    return claims;
  }

  app.get("/members", async (request, reply) => {
    const claims = await requireAdmin(request);
    return reply
      .code(200)
      .send({ items: await listMembers(deps.pool, claims.tid) });
  });

  app.post("/members", async (request, reply) => {
    const claims = await requireAdmin(request);
    const body = inviteMemberRequestSchema.parse(request.body);
    return reply.code(201).send(await inviteMember(deps.pool, claims, body));
  });

  app.patch("/members/:userId", async (request, reply) => {
    const claims = await requireAdmin(request);
    const { userId } = userParamsSchema.parse(request.params);
    const body = updateMemberRoleRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await changeMemberRole(deps.pool, claims, userId, body));
  });

  app.delete("/members/:userId", async (request, reply) => {
    const claims = await requireAdmin(request);
    const { userId } = userParamsSchema.parse(request.params);
    await removeMember(deps.pool, claims, userId);
    return reply.code(204).send();
  });
}
