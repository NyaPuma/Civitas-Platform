import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { createPublicProposalRequestSchema } from "@civitas/contracts";
import {
  NotFoundError,
  RateLimitError,
  type QuotaBackend,
  type QuotaResult,
} from "@civitas/service-kit";
import type { TenantResolver } from "@civitas/tenancy";
import { clientAddress, requireHostTenant } from "../host-tenant.ts";
import {
  createPublicProposal,
  getPublicProposal,
  listPublicProposals,
} from "../proposals.ts";

export interface ProposalRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  /** Anonymous proposals per tenant+IP. */
  proposalQuota: QuotaBackend;
  /** Per-tenant ceiling across every IP, so rotated addresses cannot bypass it. */
  proposalGlobalQuota: QuotaBackend;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const listQuerySchema = z.object({ cycleId: z.string().uuid().optional() });

/**
 * Public proposal paths: anonymous submission plus the published-only
 * discovery projection. Every tenant comes from the verified host.
 */
export function registerProposalRoutes(
  app: FastifyInstance,
  deps: ProposalRouteDeps,
): void {
  app.get("/public/proposals", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const query = listQuerySchema.parse(request.query);
    const items = await listPublicProposals(
      deps.pool,
      tenant.tenantId,
      query.cycleId,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items });
  });

  app.get("/public/proposals/:id", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Proposal not found");
    const proposal = await getPublicProposal(
      deps.pool,
      tenant.tenantId,
      parsed.data.id,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send(proposal);
  });

  app.post("/public/proposals", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const input = createPublicProposalRequestSchema.parse(request.body);

    // Honeypot: a filled invisible field means a bot. Reply exactly like a
    // real submission but write nothing, so the bot cannot tell the difference.
    if (input.honeypot) {
      return reply.code(201).send({ reference: randomUUID() });
    }

    let decision: QuotaResult;
    try {
      decision = await deps.proposalQuota.consume(
        `${tenant.tenantId}:${clientAddress(request, deps.trustProxy)}`,
      );
      // Only a client inside its own bucket spends the shared tenant budget,
      // so one blocked address cannot drain it for everybody.
      if (decision.allowed) {
        decision = await deps.proposalGlobalQuota.consume(tenant.tenantId);
      }
    } catch {
      // Redis outage: fail open for anonymous proposals (moderation and the
      // database constraints still bound the damage) and keep it in the logs.
      request.log.warn("public proposal rate limit unavailable; allowing request");
      decision = { allowed: true, retryAfterSeconds: 0 };
    }
    if (!decision.allowed) throw new RateLimitError(decision.retryAfterSeconds);

    const proposal = await createPublicProposal(
      deps.pool,
      tenant.tenantId,
      input,
      request.id,
    );
    return reply.code(201).send(proposal);
  });
}
