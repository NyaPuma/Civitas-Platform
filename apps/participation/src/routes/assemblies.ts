import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  amendAssemblyMotionRequestSchema,
  createAssemblyAgendaItemRequestSchema,
  createAssemblyMeetingRequestSchema,
  createAssemblyMotionRequestSchema,
  createAssemblyVotingRecordRequestSchema,
  transitionAssemblyMeetingRequestSchema,
  updateAssemblyAgendaItemRequestSchema,
  updateAssemblyMeetingRequestSchema,
  updateAssemblyMotionStatusRequestSchema,
} from "@civitas/contracts";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  amendMotion,
  createAgendaItem,
  createAssemblyMeeting,
  createMotion,
  getAssemblyMeeting,
  listAssemblyMeetings,
  listMotionVersions,
  publishVotingRecord,
  recordVotingRecord,
  transitionAssemblyMeeting,
  transitionMotion,
  updateAgendaItem,
  updateAssemblyMeeting,
} from "../assemblies.ts";

export interface AssemblyRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

const meetingParamsSchema = z.object({ id: z.string().uuid() });
const itemParamsSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
});
const motionParamsSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
  motionId: z.string().uuid(),
});
const recordParamsSchema = motionParamsSchema.extend({
  recordId: z.string().uuid(),
});

/**
 * Staff assembly records. Reads need `participation:read`; every write —
 * meetings, agenda, motions, amendments and voting records — needs
 * `assembly:manage`. The permission check runs before any id is trusted, and
 * the tenant always comes from the verified principal. Public host-resolved
 * routes are a separate surface (Task 10).
 */
export function registerAssemblyRoutes(
  app: FastifyInstance,
  deps: AssemblyRouteDeps,
): void {
  app.get("/assemblies", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    return reply
      .code(200)
      .send({ items: await listAssemblyMeetings(deps.pool, context) });
  });

  app.post("/assemblies", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "assembly:manage",
    );
    const body = createAssemblyMeetingRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createAssemblyMeeting(deps.pool, context, body));
  });

  app.get("/assemblies/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    const { id } = meetingParamsSchema.parse(request.params);
    return reply.code(200).send(await getAssemblyMeeting(deps.pool, context, id));
  });

  app.patch("/assemblies/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "assembly:manage",
    );
    const { id } = meetingParamsSchema.parse(request.params);
    const body = updateAssemblyMeetingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await updateAssemblyMeeting(deps.pool, context, id, body));
  });

  app.post("/assemblies/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "assembly:manage",
    );
    const { id } = meetingParamsSchema.parse(request.params);
    const body = transitionAssemblyMeetingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await transitionAssemblyMeeting(deps.pool, context, id, body));
  });

  app.post("/assemblies/:id/agenda-items", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "assembly:manage",
    );
    const { id } = meetingParamsSchema.parse(request.params);
    const body = createAssemblyAgendaItemRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createAgendaItem(deps.pool, context, id, body));
  });

  app.patch(
    "/assemblies/:id/agenda-items/:itemId",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "assembly:manage",
      );
      const { id, itemId } = itemParamsSchema.parse(request.params);
      const body = updateAssemblyAgendaItemRequestSchema.parse(request.body);
      return reply
        .code(200)
        .send(await updateAgendaItem(deps.pool, context, id, itemId, body));
    },
  );

  app.post(
    "/assemblies/:id/agenda-items/:itemId/motions",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "assembly:manage",
      );
      const { id, itemId } = itemParamsSchema.parse(request.params);
      const body = createAssemblyMotionRequestSchema.parse(request.body);
      return reply
        .code(201)
        .send(await createMotion(deps.pool, context, id, itemId, body));
    },
  );

  app.get(
    "/assemblies/:id/agenda-items/:itemId/motions/:motionId/versions",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:read",
      );
      const { id, itemId, motionId } = motionParamsSchema.parse(request.params);
      const items = await listMotionVersions(
        deps.pool,
        context,
        id,
        itemId,
        motionId,
      );
      return reply.code(200).send({ items });
    },
  );

  app.post(
    "/assemblies/:id/agenda-items/:itemId/motions/:motionId/amendments",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "assembly:manage",
      );
      const { id, itemId, motionId } = motionParamsSchema.parse(request.params);
      const body = amendAssemblyMotionRequestSchema.parse(request.body);
      return reply
        .code(201)
        .send(
          await amendMotion(deps.pool, context, id, itemId, motionId, body),
        );
    },
  );

  app.post(
    "/assemblies/:id/agenda-items/:itemId/motions/:motionId/status",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "assembly:manage",
      );
      const { id, itemId, motionId } = motionParamsSchema.parse(request.params);
      const body = updateAssemblyMotionStatusRequestSchema.parse(request.body);
      return reply
        .code(200)
        .send(
          await transitionMotion(deps.pool, context, id, itemId, motionId, body),
        );
    },
  );

  app.post(
    "/assemblies/:id/agenda-items/:itemId/motions/:motionId/voting-records",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "assembly:manage",
      );
      const { id, itemId, motionId } = motionParamsSchema.parse(request.params);
      const body = createAssemblyVotingRecordRequestSchema.parse(request.body);
      return reply
        .code(201)
        .send(
          await recordVotingRecord(
            deps.pool,
            context,
            id,
            itemId,
            motionId,
            body,
          ),
        );
    },
  );

  app.post(
    "/assemblies/:id/agenda-items/:itemId/motions/:motionId/voting-records/:recordId/publish",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "assembly:manage",
      );
      const { id, itemId, motionId, recordId } = recordParamsSchema.parse(
        request.params,
      );
      return reply
        .code(200)
        .send(
          await publishVotingRecord(
            deps.pool,
            context,
            id,
            itemId,
            motionId,
            recordId,
          ),
        );
    },
  );
}
