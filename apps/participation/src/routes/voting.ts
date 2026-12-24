import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  castBallotRequestSchema,
  voterAssertionRequestSchema,
} from "@civitas/contracts";
import {
  NotFoundError,
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import type { TenantResolver } from "@civitas/tenancy";
import { requireHostTenant } from "../host-tenant.ts";
import {
  VotingUnavailableError,
  type VoterIdentityProvider,
} from "../voter-identity.ts";
import {
  castBallot,
  getVotingState,
  issueVoterNonce,
  recomputeResults,
  type NonceStore,
} from "../voting.ts";

export interface VotingRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  provider: VoterIdentityProvider | null;
  nonceStore: NonceStore;
}

const idParamsSchema = z.object({ id: z.string().uuid() });

/** Without a verified-voter provider every ballot endpoint is a 503. */
function requireProvider(
  provider: VoterIdentityProvider | null,
): VoterIdentityProvider {
  if (!provider) throw new VotingUnavailableError();
  return provider;
}

/**
 * Citizen voting boundary. Reads and writes are host-resolved (there are no
 * citizen accounts), the ballot write needs a single-use nonce, and the only
 * staff route is the tally recompute behind `participation:publish`.
 */
export function registerVotingRoutes(
  app: FastifyInstance,
  deps: VotingRouteDeps,
): void {
  app.get("/cycles/:id/voting", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Budget cycle not found");
    const state = await getVotingState(
      deps.pool,
      tenant.tenantId,
      parsed.data.id,
      deps.provider !== null,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=10")
      .send(state);
  });

  app.post("/voter/assertion", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const provider = requireProvider(deps.provider);
    const body = voterAssertionRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(
        await issueVoterNonce(
          deps.pool,
          provider,
          deps.nonceStore,
          tenant.tenantId,
          body,
        ),
      );
  });

  app.post("/cycles/:id/ballots", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    requireProvider(deps.provider);
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Budget cycle not found");
    const body = castBallotRequestSchema.parse(request.body);
    return reply
      .code(201)
      .header("cache-control", "no-store")
      .send(
        await castBallot(
          deps.pool,
          deps.nonceStore,
          tenant.tenantId,
          parsed.data.id,
          body,
        ),
      );
  });

  app.post(
    "/participation/cycles/:id/results/recompute",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:publish",
      );
      const { id } = idParamsSchema.parse(request.params);
      return reply
        .code(200)
        .send(await recomputeResults(deps.pool, context, id));
    },
  );
}
