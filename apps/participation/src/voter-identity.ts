import { createHmac } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { AppError, UnauthorizedError } from "@civitas/service-kit";

/**
 * The verified-voter boundary. A provider proves who the voter is and
 * extracts the eligibility key the service checks against the cycle roll;
 * the service decides whether that identity may vote in a cycle.
 */
export interface VoterIdentityProvider {
  readonly mode: "oidc" | "fixture";
  verify(
    assertion: string,
    cycleId: string,
    expectedNonce?: string,
  ): Promise<{ subject: string; eligibilityKey: string }>;
}

/** Canonical eligibility identifier: NIF digits only, e-mail lower-cased, otherwise trimmed. */
export function normalizeEligibilityKey(claim: string, value: string): string {
  if (claim === "nif") return value.replace(/\D/g, "");
  if (claim === "email") return value.trim().toLowerCase();
  return value.trim();
}

/** Hex HMAC-SHA256 of `claim:normalized` under the deployment pepper. */
export function hashEligibilityKey(
  claim: string,
  value: string,
  pepper: string,
): string {
  return createHmac("sha256", pepper)
    .update(`${claim}:${normalizeEligibilityKey(claim, value)}`)
    .digest("hex");
}

/** 503: no provider is configured, so no ballot can be accepted. */
export class VotingUnavailableError extends AppError {
  constructor(message = "Voting is not available") {
    super("voting_unavailable", 503, message);
  }
}

export interface OidcVoterIdentityOptions {
  issuer: string;
  audience: string;
  jwksUrl: string;
  /** Claim carrying the eligibility identifier; defaults to `sub`. */
  eligibilityClaim?: string;
}

/**
 * Production boundary: a signed citizen assertion verified against the
 * configured issuer, audience and JWKS. With no configuration it fails
 * closed instead of trusting anything.
 */
export class OidcVoterIdentityProvider implements VoterIdentityProvider {
  readonly mode = "oidc" as const;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly issuer: string;
  private readonly audience: string;
  private readonly eligibilityClaim: string;

  constructor(options: OidcVoterIdentityOptions) {
    if (!options.issuer || !options.audience || !options.jwksUrl) {
      throw new VotingUnavailableError(
        "The voter identity provider is not configured",
      );
    }
    this.issuer = options.issuer;
    this.audience = options.audience;
    this.eligibilityClaim = options.eligibilityClaim?.trim() || "sub";
    this.jwks = createRemoteJWKSet(new URL(options.jwksUrl));
  }

  async verify(
    assertion: string,
    _cycleId: string,
    expectedNonce?: string,
  ): Promise<{ subject: string; eligibilityKey: string }> {
    let payload: Awaited<ReturnType<typeof jwtVerify>>["payload"];
    try {
      ({ payload } = await jwtVerify(assertion, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
      }));
    } catch {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    const subject = payload.sub;
    if (!subject) throw new UnauthorizedError("Invalid voter assertion");
    if (expectedNonce !== undefined && payload.nonce !== expectedNonce) {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    const claimValue = payload[this.eligibilityClaim];
    if (typeof claimValue !== "string") {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    const eligibilityKey = normalizeEligibilityKey(
      this.eligibilityClaim,
      claimValue,
    );
    if (!eligibilityKey) throw new UnauthorizedError("Invalid voter assertion");
    return { subject, eligibilityKey };
  }
}

export const FIXTURE_ASSERTION_PREFIX = "fixture:";

/**
 * Development fixture: `fixture:<subject>` identifies the voter. A subject
 * beginning with "ineligible" exercises the rejection path; it is never
 * reachable in production because the factory refuses the flag there.
 */
export class FixtureVoterIdentityProvider implements VoterIdentityProvider {
  readonly mode = "fixture" as const;

  async verify(
    assertion: string,
    _cycleId: string,
  ): Promise<{ subject: string; eligibilityKey: string }> {
    if (!assertion.startsWith(FIXTURE_ASSERTION_PREFIX)) {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    const subject = assertion.slice(FIXTURE_ASSERTION_PREFIX.length).trim();
    if (!subject || subject.length > 200) {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    return { subject, eligibilityKey: subject };
  }
}

export interface VoterIdentityConfig {
  allowFixtureIdentity: boolean;
  nodeEnv?: string;
  oidc?: {
    issuer?: string | null;
    audience?: string | null;
    jwksUrl?: string | null;
    authUrl?: string | null;
    tokenUrl?: string | null;
    clientId?: string | null;
    clientSecret?: string | null;
    redirectUri?: string | null;
    scopes?: string | null;
    eligibilityClaim?: string | null;
    hashPepper?: string | null;
  };
  /** Eligibility claim name; defaults to `sub`. The `oidc` copy wins when both are set. */
  eligibilityClaim?: string | null;
  /** HMAC pepper for eligibility identifiers. The `oidc` copy wins when both are set. */
  hashPepper?: string | null;
}

function present(value?: string | null): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

/**
 * Resolves the configured provider, or null when none is: a null provider
 * makes every ballot endpoint answer 503 and the voting state report
 * `votingEnabled: false`. The fixture is a development convenience only and
 * enabling it in production is a startup error, not a runtime surprise.
 * Any voter OIDC setting present without the full set (pepper included) is
 * likewise a startup error naming the missing environment keys; only a
 * completely unset configuration leaves voting disabled.
 */
export function createVoterIdentityProvider(
  config: VoterIdentityConfig,
): VoterIdentityProvider | null {
  const nodeEnv = config.nodeEnv ?? process.env.NODE_ENV ?? "development";
  if (config.allowFixtureIdentity && nodeEnv === "production") {
    throw new Error(
      "PARTICIPATION_ALLOW_FIXTURE_IDENTITY cannot be enabled in production",
    );
  }
  const oidc = config.oidc ?? {};
  const values = {
    issuer: present(oidc.issuer),
    audience: present(oidc.audience),
    jwksUrl: present(oidc.jwksUrl),
    authUrl: present(oidc.authUrl),
    tokenUrl: present(oidc.tokenUrl),
    clientId: present(oidc.clientId),
    clientSecret: present(oidc.clientSecret),
    redirectUri: present(oidc.redirectUri),
    hashPepper: present(oidc.hashPepper) ?? present(config.hashPepper),
  };
  const required: ReadonlyArray<readonly [string, string | undefined]> = [
    ["PARTICIPATION_VOTER_ISSUER", values.issuer],
    ["PARTICIPATION_VOTER_AUDIENCE", values.audience],
    ["PARTICIPATION_VOTER_JWKS_URL", values.jwksUrl],
    ["PARTICIPATION_VOTER_AUTH_URL", values.authUrl],
    ["PARTICIPATION_VOTER_TOKEN_URL", values.tokenUrl],
    ["PARTICIPATION_VOTER_CLIENT_ID", values.clientId],
    ["PARTICIPATION_VOTER_CLIENT_SECRET", values.clientSecret],
    ["PARTICIPATION_VOTER_REDIRECT_URI", values.redirectUri],
    ["PARTICIPATION_VOTER_HASH_PEPPER", values.hashPepper],
  ];
  const anySet = required.some(([, value]) => value !== undefined);
  const missing = required
    .filter(([, value]) => value === undefined)
    .map(([envName]) => envName);
  if (anySet && missing.length > 0) {
    throw new Error(
      `Incomplete voter OIDC configuration; missing environment variables: ${missing.join(", ")}`,
    );
  }
  if (config.allowFixtureIdentity) {
    return new FixtureVoterIdentityProvider();
  }
  if (!anySet) return null;
  return new OidcVoterIdentityProvider({
    issuer: values.issuer!,
    audience: values.audience!,
    jwksUrl: values.jwksUrl!,
    eligibilityClaim:
      present(oidc.eligibilityClaim) ?? present(config.eligibilityClaim),
  });
}
