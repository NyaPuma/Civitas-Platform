import { createRemoteJWKSet, jwtVerify } from "jose";
import { AppError, UnauthorizedError } from "@civitas/service-kit";

/**
 * The verified-voter boundary. A provider proves who the voter is; the
 * service decides whether that identity may vote in a cycle. There is no
 * citizen identity provider in the platform yet, so the only working
 * implementation is the development fixture.
 */
export interface VoterIdentityProvider {
  verify(
    assertion: string,
    cycleId: string,
  ): Promise<{ subject: string; eligible: boolean }>;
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
}

/**
 * Production boundary: a signed citizen assertion verified against the
 * configured issuer, audience and JWKS. With no configuration it fails
 * closed instead of trusting anything.
 */
export class OidcVoterIdentityProvider implements VoterIdentityProvider {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(options: OidcVoterIdentityOptions) {
    if (!options.issuer || !options.audience || !options.jwksUrl) {
      throw new VotingUnavailableError(
        "The voter identity provider is not configured",
      );
    }
    this.issuer = options.issuer;
    this.audience = options.audience;
    this.jwks = createRemoteJWKSet(new URL(options.jwksUrl));
  }

  async verify(
    assertion: string,
    _cycleId: string,
  ): Promise<{ subject: string; eligible: boolean }> {
    let subject: string | undefined;
    try {
      const { payload } = await jwtVerify(assertion, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
      });
      subject = payload.sub;
    } catch {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    if (!subject) throw new UnauthorizedError("Invalid voter assertion");
    return { subject, eligible: true };
  }
}

export const FIXTURE_ASSERTION_PREFIX = "fixture:";

/**
 * Development fixture: `fixture:<subject>` identifies the voter. A subject
 * beginning with "ineligible" exercises the rejection path; it is never
 * reachable in production because the factory refuses the flag there.
 */
export class FixtureVoterIdentityProvider implements VoterIdentityProvider {
  async verify(
    assertion: string,
    _cycleId: string,
  ): Promise<{ subject: string; eligible: boolean }> {
    if (!assertion.startsWith(FIXTURE_ASSERTION_PREFIX)) {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    const subject = assertion.slice(FIXTURE_ASSERTION_PREFIX.length).trim();
    if (!subject || subject.length > 200) {
      throw new UnauthorizedError("Invalid voter assertion");
    }
    return { subject, eligible: !subject.startsWith("ineligible") };
  }
}

export interface VoterIdentityConfig {
  allowFixtureIdentity: boolean;
  nodeEnv?: string;
  oidc?: {
    issuer?: string | null;
    audience?: string | null;
    jwksUrl?: string | null;
  };
}

/**
 * Resolves the configured provider, or null when none is: a null provider
 * makes every ballot endpoint answer 503 and the voting state report
 * `votingEnabled: false`. The fixture is a development convenience only and
 * enabling it in production is a startup error, not a runtime surprise.
 */
export function createVoterIdentityProvider(
  config: VoterIdentityConfig,
): VoterIdentityProvider | null {
  const nodeEnv = config.nodeEnv ?? process.env.NODE_ENV ?? "development";
  if (config.allowFixtureIdentity) {
    if (nodeEnv === "production") {
      throw new Error(
        "PARTICIPATION_ALLOW_FIXTURE_IDENTITY cannot be enabled in production",
      );
    }
    return new FixtureVoterIdentityProvider();
  }
  const { issuer, audience, jwksUrl } = config.oidc ?? {};
  if (issuer && audience && jwksUrl) {
    return new OidcVoterIdentityProvider({ issuer, audience, jwksUrl });
  }
  return null;
}
