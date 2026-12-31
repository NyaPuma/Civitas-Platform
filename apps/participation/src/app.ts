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
import { registerTransparencyRoutes } from "./routes/transparency.ts";
import {
  createPublicMinutesResolver,
  registerPublicAssemblyRoutes,
  type MinutesResolver,
} from "./routes/public-assembly.ts";
import { createVoterIdentityProvider } from "./voter-identity.ts";
import {
  createVoterLoginStateStore,
  type VoterLoginConfig,
} from "./voter-login.ts";
import {
  createNonceStore,
  VOTER_ASSERTION_GLOBAL_RATE_LIMIT_PER_MINUTE,
  VOTER_ASSERTION_RATE_LIMIT_PER_MINUTE,
  VOTER_CALLBACK_RATE_LIMIT_PER_MINUTE,
  VOTER_LOGIN_GLOBAL_RATE_LIMIT_PER_MINUTE,
  VOTER_LOGIN_RATE_LIMIT_PER_MINUTE,
} from "./voting.ts";

export interface ParticipationAppOptions {
  config: ParticipationConfig;
  databaseUrl?: string;
  resolveTenant?: TenantResolver;
  resolveMinutes?: MinutesResolver;
  logLevel?: string;
  /** Citizen identity budgets; defaults are the constants in `voting.ts`. */
  voterRateLimits?: {
    loginPerMinute?: number;
    loginGlobalPerMinute?: number;
    assertionPerMinute?: number;
    assertionGlobalPerMinute?: number;
    callbackPerMinute?: number;
  };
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
  const voterLoginConfig: VoterLoginConfig | null =
    voterProvider?.mode === "oidc"
      ? {
          authUrl: config.voterAuthUrl,
          tokenUrl: config.voterTokenUrl,
          clientId: config.voterClientId,
          clientSecret: config.voterClientSecret,
          redirectUri: config.voterRedirectUri,
          scopes: config.voterScopes,
        }
      : null;
  const voterLimits = options.voterRateLimits ?? {};
  registerVotingRoutes(app, {
    pool,
    verifyToken,
    resolveTenant,
    trustProxy: config.trustProxy,
    provider: voterProvider,
    nonceStore: createNonceStore(redis),
    loginStateStore: createVoterLoginStateStore(redis),
    loginConfig: voterLoginConfig,
    eligibilityClaim: config.voterEligibilityClaim,
    hashPepper: config.voterHashPepper,
    voterLoginQuota: createQuotaBackend({
      redis,
      limitPerMinute:
        voterLimits.loginPerMinute ?? VOTER_LOGIN_RATE_LIMIT_PER_MINUTE,
      scope: "participation-voter-login",
    }),
    voterLoginGlobalQuota: createQuotaBackend({
      redis,
      limitPerMinute:
        voterLimits.loginGlobalPerMinute ??
        VOTER_LOGIN_GLOBAL_RATE_LIMIT_PER_MINUTE,
      scope: "participation-voter-login-global",
    }),
    voterAssertionQuota: createQuotaBackend({
      redis,
      limitPerMinute:
        voterLimits.assertionPerMinute ??
        VOTER_ASSERTION_RATE_LIMIT_PER_MINUTE,
      scope: "participation-voter-assertion",
    }),
    voterAssertionGlobalQuota: createQuotaBackend({
      redis,
      limitPerMinute:
        voterLimits.assertionGlobalPerMinute ??
        VOTER_ASSERTION_GLOBAL_RATE_LIMIT_PER_MINUTE,
      scope: "participation-voter-assertion-global",
    }),
    voterCallbackQuota: createQuotaBackend({
      redis,
      limitPerMinute:
        voterLimits.callbackPerMinute ?? VOTER_CALLBACK_RATE_LIMIT_PER_MINUTE,
      scope: "participation-voter-callback",
    }),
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
  registerTransparencyRoutes(app, {
    pool,
    verifyToken,
    resolveTenant,
    trustProxy: config.trustProxy,
    fieldEncryptionKeyBase64: config.fieldEncryptionKeyBase64,
    proposalQuota,
    proposalGlobalQuota,
  });
  registerPublicAssemblyRoutes(app, {
    pool,
    resolveTenant,
    trustProxy: config.trustProxy,
    resolveMinutes:
      options.resolveMinutes ?? createPublicMinutesResolver(config.documentsUrl),
  });

  return { app, pool, verifyToken };
}
