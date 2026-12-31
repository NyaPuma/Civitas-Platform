import { env, envBool, envInt, requireEnv } from "@civitas/service-kit";

export interface ParticipationConfig {
  port: number;
  databaseUrl: string;
  publicKeyBase64: string;
  identityUrl: string;
  /** Documents service base URL, used only for its public minutes route. */
  documentsUrl: string;
  trustProxy: boolean;
  rateLimitPerMinute: number;
  /** Anonymous proposals allowed per tenant+IP per minute. */
  publicProposalRateLimitPerMinute: number;
  /** Anonymous proposals allowed per tenant per minute across all IPs. */
  publicProposalGlobalRateLimitPerMinute: number;
  redisUrl: string;
  /** Development-only voter identity; refused at startup in production. */
  allowFixtureIdentity: boolean;
  /** Citizen OIDC; every voter setting is required together to enable it. */
  voterIssuer: string;
  voterAudience: string;
  voterJwksUrl: string;
  voterAuthUrl: string;
  voterTokenUrl: string;
  voterClientId: string;
  voterClientSecret: string;
  voterRedirectUri: string;
  voterScopes: string;
  /** Claim carrying the eligibility identifier in the id_token. */
  voterEligibilityClaim: string;
  /** HMAC pepper for eligibility identifiers; required in OIDC mode. */
  voterHashPepper: string;
  /** AES-256-GCM key for sensitive fields (whistleblowing); empty = disabled. */
  fieldEncryptionKeyBase64: string;
}

export function loadParticipationConfig(): ParticipationConfig {
  return {
    port: envInt("PORT", 4008),
    databaseUrl: requireEnv("PARTICIPATION_DATABASE_URL"),
    publicKeyBase64: requireEnv("AUTH_PUBLIC_KEY_BASE64"),
    identityUrl: requireEnv("IDENTITY_URL"),
    documentsUrl: env("DOCUMENTS_URL", "http://127.0.0.1:4007"),
    trustProxy: envBool("TRUST_PROXY", false),
    rateLimitPerMinute: envInt("RATE_LIMIT_HTTP_PER_MINUTE", 600),
    publicProposalRateLimitPerMinute: envInt(
      "PUBLIC_PROPOSAL_RATE_LIMIT_PER_MINUTE",
      10,
    ),
    publicProposalGlobalRateLimitPerMinute: envInt(
      "PUBLIC_PROPOSAL_GLOBAL_RATE_LIMIT_PER_MINUTE",
      120,
    ),
    redisUrl: env("REDIS_URL", "redis://127.0.0.1:6379"),
    allowFixtureIdentity: envBool(
      "PARTICIPATION_ALLOW_FIXTURE_IDENTITY",
      false,
    ),
    voterIssuer: env("PARTICIPATION_VOTER_ISSUER", ""),
    voterAudience: env("PARTICIPATION_VOTER_AUDIENCE", ""),
    voterJwksUrl: env("PARTICIPATION_VOTER_JWKS_URL", ""),
    voterAuthUrl: env("PARTICIPATION_VOTER_AUTH_URL", ""),
    voterTokenUrl: env("PARTICIPATION_VOTER_TOKEN_URL", ""),
    voterClientId: env("PARTICIPATION_VOTER_CLIENT_ID", ""),
    voterClientSecret: env("PARTICIPATION_VOTER_CLIENT_SECRET", ""),
    voterRedirectUri: env("PARTICIPATION_VOTER_REDIRECT_URI", ""),
    voterScopes: env("PARTICIPATION_VOTER_SCOPES", "openid"),
    voterEligibilityClaim: env(
      "PARTICIPATION_VOTER_ELIGIBILITY_CLAIM",
      "sub",
    ),
    voterHashPepper: env("PARTICIPATION_VOTER_HASH_PEPPER", ""),
    fieldEncryptionKeyBase64: env("FIELD_ENCRYPTION_KEY_BASE64", ""),
  };
}
