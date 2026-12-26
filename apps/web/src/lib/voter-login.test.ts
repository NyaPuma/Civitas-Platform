import { describe, expect, it } from "vitest";
import {
  buildVoterLoginUrl,
  parseVoterLoginFragment,
  validCycleId,
} from "./voter-login.ts";

const cycleId = "11111111-1111-4111-8111-111111111111";

describe("parseVoterLoginFragment", () => {
  it("returns the nonce from a voterNonce fragment", () => {
    expect(parseVoterLoginFragment("#voterNonce=abc123")).toEqual({
      kind: "nonce",
      nonce: "abc123",
    });
    expect(parseVoterLoginFragment("#voting=error&voterNonce=x%20y")).toEqual({
      kind: "nonce",
      nonce: "x y",
    });
  });

  it("returns denied and error outcomes", () => {
    expect(parseVoterLoginFragment("#voting=denied")).toEqual({
      kind: "denied",
    });
    expect(parseVoterLoginFragment("#voting=error")).toEqual({
      kind: "error",
    });
  });

  it("returns none for an absent, empty or unrelated fragment", () => {
    for (const hash of ["", "#", "#section-2", "#voterNonce=", "#voting=other"]) {
      expect(parseVoterLoginFragment(hash), hash).toEqual({ kind: "none" });
    }
  });
});

describe("validCycleId", () => {
  it("accepts a uuid and rejects missing or malformed values", () => {
    expect(validCycleId(cycleId)).toBe(cycleId);
    for (const value of [null, "", "not-a-uuid", "../etc", `${cycleId}x`]) {
      expect(validCycleId(value), String(value)).toBeNull();
    }
  });
});

describe("buildVoterLoginUrl", () => {
  it("preserves the tenant hostname and the web origin port in returnTo", () => {
    const target = new URL(
      buildVoterLoginUrl({
        participationBase: "http://127.0.0.1:4008",
        tenantHost: "riverton.localhost:3000",
        tenantProtocol: "http",
        cycleId,
      }),
    );
    expect(target.hostname).toBe("riverton.localhost");
    expect(target.port).toBe("4008");
    expect(target.pathname).toBe("/public/voter/login");
    expect(target.searchParams.get("cycleId")).toBe(cycleId);
    expect(target.searchParams.get("returnTo")).toBe(
      `http://riverton.localhost:3000/participation/${cycleId}`,
    );
  });

  it("keeps the participation scheme and port behind a proxy origin", () => {
    const target = new URL(
      buildVoterLoginUrl({
        participationBase: "https://participation.internal:4008",
        tenantHost: "alpha.test",
        tenantProtocol: "https:",
        cycleId,
      }),
    );
    expect(target.hostname).toBe("alpha.test");
    expect(target.port).toBe("4008");
    expect(target.protocol).toBe("https:");
    expect(target.searchParams.get("returnTo")).toBe(
      `https://alpha.test/participation/${cycleId}`,
    );
  });
});
