import {
  createHash,
  createHmac,
  generateKeyPairSync,
  type KeyObject,
} from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { importPKCS8, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UnauthorizedError } from "@civitas/service-kit";
import {
  createVoterIdentityProvider,
  FixtureVoterIdentityProvider,
  hashEligibilityKey,
  normalizeEligibilityKey,
  OidcVoterIdentityProvider,
  VotingUnavailableError,
} from "../../src/voter-identity.ts";

const cycleId = "11111111-1111-4111-8111-111111111111";
const ISSUER = "https://idp.example.test";
const AUDIENCE = "voter-client";
const KID = "test-key";

let jwksServer: Server;
let jwksUrl: string;
let signingKey: Awaited<ReturnType<typeof importPKCS8>>;

beforeAll(async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const publicJwk = publicKey.export({ format: "jwk" });
  const privatePem = (
    privateKey as KeyObject
  ).export({ type: "pkcs8", format: "pem" }) as string;
  signingKey = await importPKCS8(privatePem, "RS256");
  jwksServer = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        keys: [{ ...publicJwk, kid: KID, alg: "RS256", use: "sig" }],
      }),
    );
  });
  await new Promise<void>((resolve) => {
    jwksServer.listen(0, "127.0.0.1", resolve);
  });
  const { port } = jwksServer.address() as AddressInfo;
  jwksUrl = `http://127.0.0.1:${port}/jwks`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    jwksServer.close((error) => (error ? reject(error) : resolve()));
  });
});

async function signToken(
  subject: string,
  extraClaims: Record<string, unknown> = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT(extraClaims)
    .setProtectedHeader({ alg: "RS256", kid: KID })
    .setSubject(subject)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(signingKey);
}

function oidcProvider(eligibilityClaim?: string): OidcVoterIdentityProvider {
  return new OidcVoterIdentityProvider({
    issuer: ISSUER,
    audience: AUDIENCE,
    jwksUrl,
    ...(eligibilityClaim ? { eligibilityClaim } : {}),
  });
}

const fullOidc = {
  issuer: ISSUER,
  audience: AUDIENCE,
  jwksUrl: "https://idp.example.test/jwks",
  authUrl: "https://idp.example.test/authorize",
  tokenUrl: "https://idp.example.test/token",
  clientId: "voter-client-id",
  clientSecret: "test-client-secret",
  redirectUri: "https://tenant.example.test/voter/callback",
  hashPepper: "test-pepper",
};

describe("voter identity providers", () => {
  it("maps a fixture assertion to a subject and eligibility key", async () => {
    const provider = new FixtureVoterIdentityProvider();
    await expect(
      provider.verify("fixture:citizen-42", cycleId),
    ).resolves.toEqual({
      subject: "citizen-42",
      eligibilityKey: "citizen-42",
    });
    expect(provider.mode).toBe("fixture");
  });

  it("returns the eligibility key for an otherwise ineligible fixture subject", async () => {
    const provider = new FixtureVoterIdentityProvider();
    await expect(
      provider.verify("fixture:ineligible-citizen", cycleId),
    ).resolves.toEqual({
      subject: "ineligible-citizen",
      eligibilityKey: "ineligible-citizen",
    });
  });

  it("rejects a malformed assertion", async () => {
    const provider = new FixtureVoterIdentityProvider();
    await expect(
      provider.verify("not-a-fixture", cycleId),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("refuses the fixture provider in production", () => {
    expect(() =>
      createVoterIdentityProvider({
        allowFixtureIdentity: true,
        nodeEnv: "production",
      }),
    ).toThrow(/production/);
  });

  it("allows the fixture provider outside production", () => {
    expect(
      createVoterIdentityProvider({
        allowFixtureIdentity: true,
        nodeEnv: "test",
      }),
    ).toBeInstanceOf(FixtureVoterIdentityProvider);
  });

  it("returns no provider when nothing is configured", () => {
    expect(
      createVoterIdentityProvider({
        allowFixtureIdentity: false,
        nodeEnv: "production",
      }),
    ).toBeNull();
  });

  it("returns no provider when every OIDC field is an empty string", () => {
    expect(
      createVoterIdentityProvider({
        allowFixtureIdentity: false,
        nodeEnv: "test",
        oidc: {
          issuer: "",
          audience: "",
          jwksUrl: "",
          authUrl: "",
          tokenUrl: "",
          clientId: "",
          clientSecret: "",
          redirectUri: "",
          hashPepper: "",
        },
      }),
    ).toBeNull();
  });

  it("fails closed when the OIDC provider is not configured", () => {
    expect(
      () =>
        new OidcVoterIdentityProvider({
          issuer: "",
          audience: "",
          jwksUrl: "",
        }),
    ).toThrow(VotingUnavailableError);
  });

  it("builds an OIDC provider from a complete configuration", () => {
    const provider = createVoterIdentityProvider({
      allowFixtureIdentity: false,
      nodeEnv: "test",
      oidc: fullOidc,
    });
    expect(provider).toBeInstanceOf(OidcVoterIdentityProvider);
    expect(provider?.mode).toBe("oidc");
  });

  it("throws naming the missing keys when only the issuer is set", () => {
    let message = "";
    try {
      createVoterIdentityProvider({
        allowFixtureIdentity: false,
        nodeEnv: "test",
        oidc: { issuer: ISSUER },
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("PARTICIPATION_VOTER_AUDIENCE");
    expect(message).toContain("PARTICIPATION_VOTER_JWKS_URL");
    expect(message).toContain("PARTICIPATION_VOTER_AUTH_URL");
    expect(message).toContain("PARTICIPATION_VOTER_TOKEN_URL");
    expect(message).toContain("PARTICIPATION_VOTER_CLIENT_ID");
    expect(message).toContain("PARTICIPATION_VOTER_CLIENT_SECRET");
    expect(message).toContain("PARTICIPATION_VOTER_REDIRECT_URI");
    expect(message).toContain("PARTICIPATION_VOTER_HASH_PEPPER");
    expect(message).not.toContain(ISSUER);
  });

  it("throws naming the pepper when OIDC is set without it, without leaking secrets", () => {
    const { hashPepper: _hashPepper, ...withoutPepper } = fullOidc;
    let message = "";
    try {
      createVoterIdentityProvider({
        allowFixtureIdentity: false,
        nodeEnv: "test",
        oidc: withoutPepper,
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("PARTICIPATION_VOTER_HASH_PEPPER");
    expect(message).not.toContain(fullOidc.clientSecret);
  });
});

describe("OIDC assertion verification", () => {
  it("extracts and normalizes the configured nif claim", async () => {
    const token = await signToken("user-1", { nif: "123 456 789" });
    await expect(
      oidcProvider("nif").verify(token, cycleId),
    ).resolves.toEqual({ subject: "user-1", eligibilityKey: "123456789" });
  });

  it("defaults the eligibility claim to sub", async () => {
    const token = await signToken("user-1");
    await expect(oidcProvider().verify(token, cycleId)).resolves.toEqual({
      subject: "user-1",
      eligibilityKey: "user-1",
    });
  });

  it("rejects a missing, empty or normalizing-to-empty eligibility claim", async () => {
    const provider = oidcProvider("nif");
    for (const claims of [{}, { nif: "" }, { nif: "   " }, { nif: 123 }]) {
      const token = await signToken("user-1", claims);
      await expect(provider.verify(token, cycleId)).rejects.toBeInstanceOf(
        UnauthorizedError,
      );
    }
  });

  it("accepts a matching nonce claim and rejects a mismatched one", async () => {
    const provider = oidcProvider();
    const token = await signToken("user-1", { nonce: "state-123" });
    await expect(
      provider.verify(token, cycleId, "state-123"),
    ).resolves.toEqual({ subject: "user-1", eligibilityKey: "user-1" });
    await expect(
      provider.verify(token, cycleId, "state-other"),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("rejects an expected nonce when the token carries none", async () => {
    const token = await signToken("user-1");
    await expect(
      oidcProvider().verify(token, cycleId, "state-123"),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

describe("eligibility key normalization", () => {
  it.each([
    ["nif", "123 456 789", "123456789"],
    ["nif", " 123-456 789 ", "123456789"],
    ["email", "  Citizen@Example.COM ", "citizen@example.com"],
    ["sub", "  AbC-123 ", "AbC-123"],
    ["custom", "\tValue\n", "Value"],
  ])("normalizeEligibilityKey(%s, %j) === %j", (claim, value, expected) => {
    expect(normalizeEligibilityKey(claim, value)).toBe(expected);
  });
});

describe("eligibility key hashing", () => {
  it("is the hex HMAC-SHA256 of claim:normalized under the pepper", () => {
    const expected = createHmac("sha256", "test-pepper")
      .update("nif:123456789")
      .digest("hex");
    expect(hashEligibilityKey("nif", "123 456 789", "test-pepper")).toBe(
      expected,
    );
  });

  it("differs from the raw value and from unsalted SHA-256", () => {
    const hash = hashEligibilityKey("nif", "123 456 789", "test-pepper");
    expect(hash).not.toBe("123456789");
    expect(hash).not.toBe(
      createHash("sha256").update("123456789").digest("hex"),
    );
    expect(hash).not.toBe(
      createHash("sha256").update("nif:123456789").digest("hex"),
    );
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is stable for the same input and pepper and changes with the pepper", () => {
    const first = hashEligibilityKey("email", " A@B.example ", "pepper-one");
    expect(hashEligibilityKey("email", "a@b.example", "pepper-one")).toBe(
      first,
    );
    expect(hashEligibilityKey("email", "a@b.example", "pepper-two")).not.toBe(
      first,
    );
  });
});
