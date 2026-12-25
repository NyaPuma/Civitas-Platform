import type { FastifyInstance } from "fastify";
import { createPool, type Pool } from "@civitas/db";
import {
  createServiceApp,
  connectRedis,
  createQuotaBackend,
  createTokenVerifier,
  type TokenVerifier,
} from "@civitas/service-kit";
import { createHostResolver, type TenantResolver } from "@civitas/tenancy";
import type { ParticipationConfig } from "./config.ts";
import { registerParticipationRoutes } from "./routes/participation.ts";
import { registerProposalRoutes } from "./routes/proposals.ts";
import { registerAssessmentRoutes } from "./routes/assessments.ts";
import { registerPublicRoutes } from "./routes/public.ts";
import { registerVotingRoutes } from "./routes/voting.ts";
import { registerEligibilityRoutes } from "./routes/eligibility.ts";
import { registerResultsRoutes } from "./routes/results.ts";
import { registerAssemblyRoutes } from "./routes/assemblies.ts";
import {
  createPublicMinutesResolver,
  registerPublicAssemblyRoutes,
  type MinutesResolver,
} from "./routes/public-assembly.ts";
import { createVoterIdentityProvider } from "./voter-identity.ts";
import { createNonceStore } from "./voting.ts";

export interface ParticipationAppOptions {
  config: ParticipationConfig;
  databaseUrl?: string;
  resolveTenant?: TenantResolver;
  resolveMinutes?: MinutesResolver;
  logLevel?: string;
}

export interface ParticipationApp {
  app: FastifyInstance;
  pool: Pool;
  verifyToken: TokenVerifier;
}

export async function buildParticipationApp(
  options: ParticipationAppOptions,
): Promise<ParticipationApp> {
  const { config } = options;
  const pool = createPool({
    connectionString: options.databaseUrl ?? config.databaseUrl,
    applicationName: "civitas-participation",
  });
  const verifyToken = await createTokenVerifier({
    publicKeyBase64: config.publicKeyBase64,
  });
  const redis = await connectRedis(config.redisUrl);
  const tenantQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.rateLimitPerMinute,
    scope: "participation",
  });
  const proposalQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicProposalRateLimitPerMinute,
    scope: "participation-public-proposal",
  });
  const proposalGlobalQuota = createQuotaBackend({
    redis,
    limitPerMinute: config.publicProposalGlobalRateLimitPerMinute,
    scope: "participation-public-proposal-global",
  });
  const { app } = await createServiceApp({
    service: "participation",
    trustProxy: config.trustProxy,
    logLevel: options.logLevel,
    tenantQuota,
    verifyToken,
    readinessChecks: [
      {
        name: "postgres",
        check: async () => void (await pool.query("SELECT 1")),
      },
      ...(redis
        ? [
            {
              name: "redis",
              check: async () => {
                await redis.ping();
              },
            },
          ]
        : []),
    ],
    onShutdown: [
      async () => {
        await pool.end();
      },
      async () => {
        if (redis?.isOpen) await redis.quit();
      },
    ],
  });

  registerParticipationRoutes(app, { pool, verifyToken });
  registerAssessmentRoutes(app, { pool, verifyToken });
  const resolveTenant =
    options.resolveTenant ?? createHostResolver(config.identityUrl);
  registerPublicRoutes(app, {
    pool,
    resolveTenant,
    trustProxy: config.trustProxy,
  });
  registerProposalRoutes(app, {
    pool,
    resolveTenant,
    trustProxy: config.trustProxy,
    proposalQuota,
    proposalGlobalQuota,
  });
  // The fixture provider throws at startup when enabled in production.
  const voterProvider = createVoterIdentityProvider({
    allowFixtureIdentity: config.allowFixtureIdentity,
    oidc: {
      issuer: config.voterIssuer,
      audience: config.voterAudience,
      jwksUrl: config.voterJwksUrl,
      authUrl: config.voterAuthUrl,
      tokenUrl: config.voterTokenUrl,
      clientId: config.voterClientId,
      clientSecret: config.voterClientSecret,
      redirectUri: config.voterRedirectUri,
      scopes: config.voterScopes,
      eligibilityClaim: config.voterEligibilityClaim,
      hashPepper: config.voterHashPepper,
    },
  });
  registerVotingRoutes(app, {
    pool,
    verifyToken,
    resolveTenant,
    trustProxy: config.trustProxy,
    provider: voterProvider,
    nonceStore: createNonceStore(redis),
  });
  registerEligibilityRoutes(app, {
    pool,
    verifyToken,
    eligibilityClaim: config.voterEligibilityClaim,
    hashPepper: config.voterHashPepper,
  });
  registerResultsRoutes(app, {
    pool,
    verifyToken,
    resolveTenant,
    trustProxy: config.trustProxy,
  });
  registerAssemblyRoutes(app, { pool, verifyToken });
  registerPublicAssemblyRoutes(app, {
    pool,
    resolveTenant,
    trustProxy: config.trustProxy,
    resolveMinutes:
      options.resolveMinutes ?? createPublicMinutesResolver(config.documentsUrl),
  });

  return { app, pool, verifyToken };
}
