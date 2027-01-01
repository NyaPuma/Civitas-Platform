import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  createEnforcementReportRequestSchema,
  createUrbanInspectionRequestSchema,
  submitUrbanLicenceRequestSchema,
  urbanLicenceStatusRequestSchema,
} from "@civitas/contracts";
import {
  NotFoundError,
  RateLimitError,
  requirePrincipal,
  type QuotaBackend,
  type QuotaResult,
  type TokenVerifier,
} from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import {
  createEnforcementReport,
  createUrbanInspection,
  getUrbanLicenceStatus,
  listEnforcementReports,
  listUrbanLicences,
  setUrbanInspectionResult,
  submitUrbanLicence,
  transitionEnforcementReport,
  transitionUrbanLicence,
} from "../urbanismo.ts";

export interface UrbanismoRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  publicReportQuota: QuotaBackend;
  publicReportGlobalQuota: QuotaBackend;
  paymentsMbEntity: string;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const transitionLicenceSchema = z.object({
  status: z.enum(["in_review", "approved", "rejected", "concluded"]),
  decisionNote: z.string().trim().max(3000).optional(),
  feeCents: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
});
const inspectionResultSchema = z.object({ result: z.enum(["ok", "issues"]) });
const enforcementTransitionSchema = z.object({
  status: z.enum(["under_review", "decided", "closed"]),
});

export function registerUrbanismoRoutes(
  app: FastifyInstance,
  deps: UrbanismoRouteDeps,
): void {
  async function resolveTenantId(request: {
    headers: Record<string, unknown>;
  }): Promise<string> {
    const host = requestHost({
      host: request.headers.host as string | undefined,
      forwardedHost: request.headers["x-forwarded-host"] as string | undefined,
      trustProxy: deps.trustProxy,
    });
    if (!host) throw new NotFoundError("Unknown tenant");
    let tenant;
    try {
      tenant = await deps.resolveTenant(host);
    } catch {
      throw new NotFoundError("Unknown tenant");
    }
    if (!tenant || tenant.status !== "active") {
      throw new NotFoundError("Unknown tenant");
    }
    return tenant.tenantId;
  }

  async function consumeQuota(
    request: { ip?: string; headers: Record<string, unknown> },
    tenantId: string,
  ): Promise<void> {
    let decision: QuotaResult;
    try {
      const forwarded = request.headers["x-forwarded-for"];
      const ip =
        typeof forwarded === "string" && forwarded
          ? forwarded.split(",")[0]!.trim()
          : (request.ip ?? "unknown");
      decision = await deps.publicReportQuota.consume(`${tenantId}:${ip}`);
      if (decision.allowed) {
        decision = await deps.publicReportGlobalQuota.consume(tenantId);
      }
    } catch {
      return;
    }
    if (!decision.allowed) throw new RateLimitError(decision.retryAfterSeconds);
  }

  // Staff
  app.get("/urbanismo/licences", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listUrbanLicences(deps.pool, context) });
  });

  app.post("/urbanismo/licences/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Licence not found");
    const body = transitionLicenceSchema.parse(request.body);
    return reply.code(200).send(
      await transitionUrbanLicence(
        deps.pool,
        context,
        parsed.data.id,
        body,
        deps.paymentsMbEntity,
      ),
    );
  });

  app.post("/urbanismo/inspections", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createUrbanInspectionRequestSchema.parse(request.body);
    return reply.code(201).send(await createUrbanInspection(deps.pool, context, body));
  });

  app.post("/urbanismo/inspections/:id/result", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Inspection not found");
    const body = inspectionResultSchema.parse(request.body);
    return reply
      .code(200)
      .send(
        await setUrbanInspectionResult(deps.pool, context, parsed.data.id, body.result),
      );
  });

  app.post("/urbanismo/enforcement", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createEnforcementReportRequestSchema.parse(request.body);
    return reply.code(201).send(await createEnforcementReport(deps.pool, context, body));
  });

  app.get("/urbanismo/enforcement", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listEnforcementReports(deps.pool, context) });
  });

  app.post("/urbanismo/enforcement/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Enforcement report not found");
    const body = enforcementTransitionSchema.parse(request.body);
    return reply
      .code(200)
      .send(
        await transitionEnforcementReport(deps.pool, context, parsed.data.id, body.status),
      );
  });

  // Public
  app.post("/public/urban-licences", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = submitUrbanLicenceRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId);
    return reply.code(201).send(await submitUrbanLicence(deps.pool, tenantId, body));
  });

  app.post("/public/urban-licences/status", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = urbanLicenceStatusRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await getUrbanLicenceStatus(deps.pool, tenantId, body.code, body.email));
  });
}
