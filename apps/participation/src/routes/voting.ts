import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  castBallotRequestSchema,
  voterAssertionRequestSchema,
} from "@civitas/contracts";
import {
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  requirePrincipal,
  UnauthorizedError,
  type QuotaBackend,
  type TokenVerifier,
} from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { clientAddress, requireHostTenant } from "../host-tenant.ts";
import {
  VotingUnavailableError,
  type VoterIdentityProvider,
} from "../voter-identity.ts";
import {
  buildAuthorizeUrl,
  exchangeAuthorizationCode,
  resolveReturnTo,
  withLoginFragment,
  type VoterLoginConfig,
  type VoterLoginStateStore,
} from "../voter-login.ts";
import {
  castBallot,
  getVotingState,
  issueNonceForVerifiedIdentity,
  issueVoterNonce,
  recomputeResults,
  requireOpenVotingCycle,
  type NonceStore,
} from "../voting.ts";

export interface VotingRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  provider: VoterIdentityProvider | null;
  nonceStore: NonceStore;
  loginStateStore: VoterLoginStateStore;
  /** Server-side OIDC login settings; null unless the provider is OIDC. */
  loginConfig: VoterLoginConfig | null;
  eligibilityClaim: string;
  hashPepper: string;
  /** Login initiations per tenant+IP. */
  voterLoginQuota: QuotaBackend;
  /** Login initiations per tenant across every IP. */
  voterLoginGlobalQuota: QuotaBackend;
  /** Assertion issuances per tenant+IP. */
  voterAssertionQuota: QuotaBackend;
  /** Assertion issuances per tenant across every IP. */
  voterAssertionGlobalQuota: QuotaBackend;
  /** Callback arrivals per IP (tenant unknown until state is consumed). */
  voterCallbackQuota: QuotaBackend;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const loginQuerySchema = z.object({
  cycleId: z.string().uuid(),
  returnTo: z.string().min(1).max(2048).optional(),
});
const callbackQuerySchema = z.object({
  code: z.string().min(1).max(4096).optional(),
  state: z.string().min(1).max(512).optional(),
});

/** Without a verified-voter provider every ballot endpoint is a 503. */
function requireProvider(
  provider: VoterIdentityProvider | null,
): VoterIdentityProvider {
  if (!provider) throw new VotingUnavailableError();
  return provider;
}

function hashingConfig(deps: VotingRouteDeps) {
  return { claim: deps.eligibilityClaim, pepper: deps.hashPepper };
}

/**
 * Citizen identity budgets, following the anonymous-proposal pattern:
 * per tenant+IP first, then the per-tenant ceiling (spent only when the
 * caller's own bucket allowed it). Unlike proposals these endpoints fail
 * closed when the limiter is unavailable — a citizen proof must never be
 * minted on an uncounted request. Over-limit answers 429 before any
 * state or database write.
 */
async function enforceVoterQuota(
  quota: QuotaBackend,
  key: string,
  globalQuota?: QuotaBackend,
  globalKey?: string,
): Promise<void> {
  let decision;
  try {
    decision = await quota.consume(key);
    if (decision.allowed && globalQuota && globalKey !== undefined) {
      decision = await globalQuota.consume(globalKey);
    }
  } catch {
    throw new VotingUnavailableError();
  }
  if (!decision.allowed) {
    throw new RateLimitError(decision.retryAfterSeconds);
  }
}

function redirect(
  reply: FastifyReply,
  location: string,
): FastifyReply {
  return reply
    .code(302)
    .header("location", location)
    .header("cache-control", "no-store")
    .send();
}

/**
 * Citizen voting boundary. Reads and writes are host-resolved (there are no
 * citizen accounts), the ballot write needs a single-use nonce, and the only
 * staff route is the tally recompute behind `participation:publish`. The
 * OIDC login flow (login -> IdP -> callback) and the assertion endpoint
 * funnel into the same eligibility-checked nonce issuance; codes and tokens
 * never reach the browser and callback failures are generic redirects.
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
      deps.provider?.mode ?? "none",
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=10")
      .send(state);
  });

  app.get("/public/voter/login", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const provider = requireProvider(deps.provider);
    if (provider.mode !== "oidc" || !deps.loginConfig) {
      throw new VotingUnavailableError();
    }
    const query = loginQuerySchema.safeParse(request.query);
    if (!query.success) throw new NotFoundError("Budget cycle not found");
    await requireOpenVotingCycle(
      deps.pool,
      tenant.tenantId,
      query.data.cycleId,
    );
    const host = requestHost({
      host: request.headers.host,
      forwardedHost: request.headers["x-forwarded-host"] as
        | string
        | undefined,
      trustProxy: deps.trustProxy,
    });
    const destination = host
      ? resolveReturnTo(query.data.returnTo, host)
      : null;
    if (!destination) throw new NotFoundError("Budget cycle not found");

    await enforceVoterQuota(
      deps.voterLoginQuota,
      `${tenant.tenantId}:${clientAddress(request, deps.trustProxy)}`,
      deps.voterLoginGlobalQuota,
      tenant.tenantId,
    );
    const login = await deps.loginStateStore.create({
      tenantId: tenant.tenantId,
      cycleId: query.data.cycleId,
      returnOrigin: destination.returnOrigin,
      returnTo: destination.returnTo,
    });
    return redirect(reply, buildAuthorizeUrl(deps.loginConfig, login));
  });

  app.get("/voter/callback", async (request, reply) => {
    // Before any state is spent: an over-limit arrival keeps its state.
    await enforceVoterQuota(
      deps.voterCallbackQuota,
      clientAddress(request, deps.trustProxy),
    );
    const genericError = () => redirect(reply, "/#voting=error");
    const provider = deps.provider;
    if (!provider || provider.mode !== "oidc" || !deps.loginConfig) {
      return genericError();
    }
    const query = callbackQuerySchema.safeParse(request.query);
    if (!query.success || !query.data.code || !query.data.state) {
      return genericError();
    }

    // Tenant, cycle and destination come only from the consumed record.
    let record;
    try {
      record = await deps.loginStateStore.consume(query.data.state);
    } catch {
      return genericError();
    }
    if (!record) return genericError();
    const denied = () =>
      redirect(reply, withLoginFragment(record!.returnTo, "voting=denied"));
    const failed = () =>
      redirect(reply, withLoginFragment(record!.returnTo, "voting=error"));

    let idToken: string;
    try {
      idToken = await exchangeAuthorizationCode(deps.loginConfig, {
        code: query.data.code,
        codeVerifier: record!.codeVerifier,
      });
    } catch {
      return failed();
    }

    let identity;
    try {
      identity = await provider.verify(
        idToken,
        record!.cycleId,
        record!.nonce,
      );
    } catch (error) {
      // Identity failures (bad token, nonce mismatch, missing claim) read
      // to the citizen as "not eligible"; nothing internal is echoed.
      return error instanceof UnauthorizedError ? denied() : failed();
    }

    try {
      const issued = await issueNonceForVerifiedIdentity(
        deps.pool,
        deps.nonceStore,
        record!.tenantId,
        record!.cycleId,
        identity,
        "oidc",
        hashingConfig(deps),
      );
      return redirect(
        reply,
        withLoginFragment(
          record!.returnTo,
          `voterNonce=${encodeURIComponent(issued.nonce)}`,
        ),
      );
    } catch (error) {
      return error instanceof ForbiddenError ? denied() : failed();
    }
  });

  app.post("/voter/assertion", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const provider = requireProvider(deps.provider);
    await enforceVoterQuota(
      deps.voterAssertionQuota,
      `${tenant.tenantId}:${clientAddress(request, deps.trustProxy)}`,
      deps.voterAssertionGlobalQuota,
      tenant.tenantId,
    );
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
          hashingConfig(deps),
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
