import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  createProposalAssessmentRequestSchema,
  editProposalRequestSchema,
  linkProposalDocumentRequestSchema,
  PROPOSAL_STATUSES,
  updateProposalStatusRequestSchema,
} from "@civitas/contracts";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  assessProposal,
  editProposal,
  getStaffProposal,
  linkProposalDocument,
  listStaffProposals,
  publishProposal,
  transitionProposal,
} from "../assessments.ts";

export interface AssessmentRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const listQuerySchema = z.object({
  status: z.enum(PROPOSAL_STATUSES).optional(),
  cycleId: z.string().uuid().optional(),
});

/**
 * Staff evaluation board. Every route authorizes against the verified
 * principal: operators assess and triage, content edits and document links
 * need `participation:manage`, and only `participation:publish` crosses the
 * public boundary. The permission check is the gate, never the UI.
 */
export function registerAssessmentRoutes(
  app: FastifyInstance,
  deps: AssessmentRouteDeps,
): void {
  app.get("/participation/proposals", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    const query = listQuerySchema.parse(request.query);
    return reply
      .code(200)
      .send({ items: await listStaffProposals(deps.pool, context, query) });
  });

  app.get("/participation/proposals/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .send(await getStaffProposal(deps.pool, context, id));
  });

  app.post(
    "/participation/proposals/:id/assessments",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:review",
      );
      const { id } = idParamsSchema.parse(request.params);
      const body = createProposalAssessmentRequestSchema.parse(request.body);
      return reply
        .code(201)
        .send(await assessProposal(deps.pool, context, id, body));
    },
  );

  app.post("/participation/proposals/:id/status", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    const body = updateProposalStatusRequestSchema.parse(request.body);
    // Crossing the public boundary is a publication, not a triage move.
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      body.status === "published" ? "participation:publish" : "participation:review",
    );
    return reply
      .code(200)
      .send(await transitionProposal(deps.pool, context, id, body, request.id));
  });

  app.patch("/participation/proposals/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = editProposalRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await editProposal(deps.pool, context, id, body));
  });

  app.post("/participation/proposals/:id/documents", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    const { id } = idParamsSchema.parse(request.params);
    const { documentId } = linkProposalDocumentRequestSchema.parse(request.body);
    const items = await linkProposalDocument(
      deps.pool,
      context,
      id,
      documentId,
    );
    return reply.code(201).send({ items });
  });

  app.post("/participation/proposals/:id/publish", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:publish",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .send(await publishProposal(deps.pool, context, id));
  });
}
