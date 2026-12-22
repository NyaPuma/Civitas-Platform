import { describe, expect, it } from "vitest";
import { UnauthorizedError } from "@civitas/service-kit";
import {
  createVoterIdentityProvider,
  FixtureVoterIdentityProvider,
  OidcVoterIdentityProvider,
  VotingUnavailableError,
} from "../../src/voter-identity.ts";

const cycleId = "11111111-1111-4111-8111-111111111111";

describe("voter identity providers", () => {
  it("maps a fixture assertion to a subject", async () => {
    const provider = new FixtureVoterIdentityProvider();
    await expect(provider.verify("fixture:citizen-42", cycleId)).resolves.toEqual(
      { subject: "citizen-42", eligible: true },
    );
  });

  it("marks an ineligible subject instead of accepting it", async () => {
    const provider = new FixtureVoterIdentityProvider();
    await expect(
      provider.verify("fixture:ineligible-citizen", cycleId),
    ).resolves.toEqual({ subject: "ineligible-citizen", eligible: false });
  });

  it("rejects a malformed assertion", async () => {
    const provider = new FixtureVoterIdentityProvider();
    await expect(provider.verify("not-a-fixture", cycleId)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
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
});
