import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  createAccessibilityFeedbackRequestSchema,
  createConsultationCommentRequestSchema,
  createInformationRequestSchema,
  createKpiIndicatorRequestSchema,
  createProgrammeProjectRequestSchema,
  createTransparencyContractRequestSchema,
  createWhistleblowingReportRequestSchema,
  informationRequestStatusRequestSchema,
  recordKpiValueRequestSchema,
  whistleblowingStatusRequestSchema,
} from "@civitas/contracts";
import {
  NotFoundError,
  RateLimitError,
  requirePrincipal,
  type QuotaBackend,
  type QuotaResult,
  type TokenVerifier,
} from "@civitas/service-kit";
import type { TenantResolver } from "@civitas/tenancy";
import { clientAddress, requireHostTenant } from "../host-tenant.ts";
import {
  createAccessibilityFeedback,
  createConsultationComment,
  createInformationRequest,
  createKpiIndicator,
  createProgrammeProject,
  createTransparencyContract,
  createWhistleblowingReport,
  getInformationRequestStatus,
  getPublicTransparency,
  getWhistleblowingStatus,
  listAccessibilityFeedback,
  listConsultationQueue,
  listInformationRequests,
  listKpiIndicators,
  listProgrammeProjects,
  listPublicConsultationComments,
  listTransparencyContracts,
  listWhistleblowingReports,
  moderateConsultationComment,
  recordKpiValue,
  respondInformationRequest,
  transitionWhistleblowingReport,
} from "../transparency.ts";

export interface TransparencyRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  fieldEncryptionKeyBase64: string;
  proposalQuota: QuotaBackend;
  proposalGlobalQuota: QuotaBackend;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const moderateSchema = z.object({
  decision: z.enum(["published", "rejected"]),
});
const whistleTransitionSchema = z.object({
  status: z.enum(["under_review", "concluded"]),
});
const respondSchema = z.object({
  status: z.enum(["answered", "extended", "refused"]),
  answer: z.string().trim().min(1).max(10000).optional(),
});
const commentsQuerySchema = z.object({
  targetType: z.enum(["document", "proposal", "plan", "other"]),
  targetId: z.string().min(1).max(200),
});
const queueQuerySchema = z.object({
  status: z.enum(["pending", "published", "rejected"]).default("pending"),
});

/**
 * Transparency (contracts, KPIs, programme), consultation comments,
 * whistleblowing (RGPC), LADA requests and accessibility feedback.
 * Staff routes live under /participation/transparency/* (the web BFF scope);
 * the whistleblowing queue needs the restricted `protection:sensitive`
 * permission. Public routes resolve the tenant from the host only.
 */
export function registerTransparencyRoutes(
  app: FastifyInstance,
  deps: TransparencyRouteDeps,
): void {
  async function consumePublicQuota(
    request: Parameters<typeof clientAddress>[0],
    tenantId: string,
  ): Promise<void> {
    let decision: QuotaResult;
    try {
      decision = await deps.proposalQuota.consume(
        `${tenantId}:${clientAddress(request, deps.trustProxy)}`,
      );
      if (decision.allowed) {
        decision = await deps.proposalGlobalQuota.consume(tenantId);
      }
    } catch {
      request.log.warn("public transparency rate limit unavailable; allowing request");
      return;
    }
    if (!decision.allowed) throw new RateLimitError(decision.retryAfterSeconds);
  }

  // ─── Staff: contracts / KPIs / programme ───

  app.get("/participation/transparency/contracts", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    return reply
      .code(200)
      .send({ items: await listTransparencyContracts(deps.pool, context) });
  });

  app.post("/participation/transparency/contracts", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    const body = createTransparencyContractRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createTransparencyContract(deps.pool, context, body));
  });

  app.get("/participation/transparency/indicators", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    return reply
      .code(200)
      .send({ items: await listKpiIndicators(deps.pool, context) });
  });

  app.post("/participation/transparency/indicators", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    const body = createKpiIndicatorRequestSchema.parse(request.body);
    return reply.code(201).send(await createKpiIndicator(deps.pool, context, body));
  });

  app.post(
    "/participation/transparency/indicators/:id/values",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:manage",
      );
      const parsed = idParamsSchema.safeParse(request.params);
      if (!parsed.success) throw new NotFoundError("Indicator not found");
      const body = recordKpiValueRequestSchema.parse(request.body);
      return reply
        .code(201)
        .send(await recordKpiValue(deps.pool, context, parsed.data.id, body));
    },
  );

  app.get("/participation/transparency/projects", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    return reply
      .code(200)
      .send({ items: await listProgrammeProjects(deps.pool, context) });
  });

  app.post("/participation/transparency/projects", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    const body = createProgrammeProjectRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createProgrammeProject(deps.pool, context, body));
  });

  // ─── Staff: consultation moderation ───

  app.get("/participation/transparency/comments", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:review",
    );
    const query = queueQuerySchema.parse(request.query ?? {});
    return reply.code(200).send({
      items: await listConsultationQueue(deps.pool, context, query.status),
    });
  });

  app.post(
    "/participation/transparency/comments/:id/moderate",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:review",
      );
      const parsed = idParamsSchema.safeParse(request.params);
      if (!parsed.success) throw new NotFoundError("Comment not found");
      const body = moderateSchema.parse(request.body);
      return reply
        .code(200)
        .send(
          await moderateConsultationComment(
            deps.pool,
            context,
            parsed.data.id,
            body.decision,
          ),
        );
    },
  );

  // ─── Staff: whistleblowing queue (restricted) ───

  app.get("/participation/transparency/whistleblowing", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "protection:sensitive",
    );
    return reply.code(200).send({
      items: await listWhistleblowingReports(
        deps.pool,
        context,
        deps.fieldEncryptionKeyBase64,
      ),
    });
  });

  app.post(
    "/participation/transparency/whistleblowing/:id/transition",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "protection:sensitive",
      );
      const parsed = idParamsSchema.safeParse(request.params);
      if (!parsed.success) throw new NotFoundError("Report not found");
      const body = whistleTransitionSchema.parse(request.body);
      return reply
        .code(200)
        .send(
          await transitionWhistleblowingReport(
            deps.pool,
            context,
            parsed.data.id,
            body.status,
          ),
        );
    },
  );

  // ─── Staff: LADA + accessibility feedback ───

  app.get("/participation/transparency/information-requests", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    return reply
      .code(200)
      .send({ items: await listInformationRequests(deps.pool, context) });
  });

  app.post(
    "/participation/transparency/information-requests/:id/respond",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:manage",
      );
      const parsed = idParamsSchema.safeParse(request.params);
      if (!parsed.success) throw new NotFoundError("Request not found");
      const body = respondSchema.parse(request.body);
      return reply
        .code(200)
        .send(await respondInformationRequest(deps.pool, context, parsed.data.id, body));
    },
  );

  app.get("/participation/transparency/accessibility-feedback", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    return reply
      .code(200)
      .send({ items: await listAccessibilityFeedback(deps.pool, context) });
  });

  // ─── Public ───

  app.get("/public/transparency", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send(await getPublicTransparency(deps.pool, tenant.tenantId));
  });

  app.get("/public/consultation-comments", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const query = commentsQuerySchema.parse(request.query ?? {});
    return reply.code(200).send({
      items: await listPublicConsultationComments(
        deps.pool,
        tenant.tenantId,
        query.targetType,
        query.targetId,
      ),
    });
  });

  app.post("/public/consultation-comments", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const body = createConsultationCommentRequestSchema.parse(request.body);
    await consumePublicQuota(request, tenant.tenantId);
    return reply
      .code(201)
      .send(
        await createConsultationComment(deps.pool, tenant.tenantId, body),
      );
  });

  app.post("/public/whistleblowing", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const body = createWhistleblowingReportRequestSchema.parse(request.body);
    await consumePublicQuota(request, tenant.tenantId);
    return reply.code(201).send(
      await createWhistleblowingReport(
        deps.pool,
        tenant.tenantId,
        body,
        deps.fieldEncryptionKeyBase64,
      ),
    );
  });

  app.post("/public/whistleblowing/status", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const body = whistleblowingStatusRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await getWhistleblowingStatus(deps.pool, tenant.tenantId, body.code, body.pin));
  });

  app.post("/public/information-requests", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const body = createInformationRequestSchema.parse(request.body);
    await consumePublicQuota(request, tenant.tenantId);
    return reply
      .code(201)
      .send(await createInformationRequest(deps.pool, tenant.tenantId, body));
  });

  app.post("/public/information-requests/status", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const body = informationRequestStatusRequestSchema.parse(request.body);
    return reply.code(200).send(
      await getInformationRequestStatus(
        deps.pool,
        tenant.tenantId,
        body.code,
        body.email,
      ),
    );
  });

  app.post("/public/accessibility-feedback", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const body = createAccessibilityFeedbackRequestSchema.parse(request.body);
    await consumePublicQuota(request, tenant.tenantId);
    return reply
      .code(201)
      .send(
        await createAccessibilityFeedback(deps.pool, tenant.tenantId, body),
      );
  });
}
