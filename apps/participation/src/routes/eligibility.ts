import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { importEligibilityRequestSchema } from "@civitas/contracts";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import { countEligibility, importEligibility } from "../eligibility.ts";

export interface EligibilityRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  /** Eligibility claim name from the app config (e.g. `nif`). */
  eligibilityClaim: string;
  /** HMAC pepper from the app config; never logged or returned. */
  hashPepper: string;
}

const idParamsSchema = z.object({ id: z.string().uuid() });

/**
 * Staff eligibility roll loading. Import needs `participation:manage`, the
 * counts-only summary needs `participation:read`, and the tenant always
 * comes from the verified token. Raw identifiers exist only in the request
 * body; the service hashes them before anything is persisted.
 */
export function registerEligibilityRoutes(
  app: FastifyInstance,
  deps: EligibilityRouteDeps,
): void {
  app.post(
    "/participation/cycles/:id/eligibility/imports",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:manage",
      );
      const { id } = idParamsSchema.parse(request.params);
      const body = importEligibilityRequestSchema.parse(request.body);
      const result = await importEligibility(
        deps.pool,
        context,
        id,
        body.identifiers,
        request.id,
        { claim: deps.eligibilityClaim, pepper: deps.hashPepper },
      );
      return reply.code(201).send(result);
    },
  );

  app.get("/participation/cycles/:id/eligibility", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply.code(200).send(await countEligibility(deps.pool, context, id));
  });
}
