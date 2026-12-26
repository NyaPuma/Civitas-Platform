import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { RedisClient } from "@civitas/service-kit";
import {
  buildAuthorizeUrl,
  createVoterLoginStateStore,
  exchangeAuthorizationCode,
  resolveReturnTo,
  VOTER_LOGIN_STATE_TTL_SECONDS,
  type VoterLoginConfig,
} from "../../src/voter-login.ts";

const config: VoterLoginConfig = {
  authUrl: "https://idp.example.test/authorize",
  tokenUrl: "https://idp.example.test/token",
  clientId: "voter-client",
  clientSecret: "test-client-secret",
  redirectUri: "https://app.example.test/voter/callback",
  scopes: "openid",
};

const tenantId = "11111111-1111-4111-8111-111111111111";
const cycleId = "22222222-2222-4222-8222-222222222222";

class FakeRedis {
  readonly values = new Map<string, string>();
  readonly ttls = new Map<string, number>();

  async set(
    key: string,
    value: string,
    options: { EX: number },
  ): Promise<void> {
    this.values.set(key, value);
    this.ttls.set(key, options.EX);
  }

  async getDel(key: string): Promise<string | null> {
    const value = this.values.get(key) ?? null;
    this.values.delete(key);
    return value;
  }

  asClient(): RedisClient {
    return this as unknown as RedisClient;
  }
}

describe("buildAuthorizeUrl", () => {
  it("carries state, nonce and a PKCE S256 challenge to the configured endpoint", () => {
    const login = {
      state: "state-abc",
      codeVerifier: "verifier-xyz",
      nonce: "nonce-123",
    };
    const url = new URL(buildAuthorizeUrl(config, login));

    expect(url.origin + url.pathname).toBe(
      "https://idp.example.test/authorize",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("voter-client");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://app.example.test/voter/callback",
    );
    expect(url.searchParams.get("scope")).toBe("openid");
    expect(url.searchParams.get("state")).toBe("state-abc");
    expect(url.searchParams.get("nonce")).toBe("nonce-123");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const expectedChallenge = createHash("sha256")
      .update(login.codeVerifier)
      .digest("base64url");
    expect(url.searchParams.get("code_challenge")).toBe(expectedChallenge);
  });
});

describe("voter login state store", () => {
  it("stores the login record under the state key with the TTL and consumes it once", async () => {
    const redis = new FakeRedis();
    const store = createVoterLoginStateStore(redis.asClient());

    const login = await store.create({
      tenantId,
      cycleId,
      returnOrigin: "https://alpha.test",
      returnTo: "https://alpha.test/participation/" + cycleId,
    });
    expect(login.state.length).toBeGreaterThanOrEqual(32);
    expect(login.codeVerifier.length).toBeGreaterThanOrEqual(32);
    expect(login.nonce.length).toBeGreaterThanOrEqual(32);
    expect(login.state).not.toBe(login.codeVerifier);
    expect(login.state).not.toBe(login.nonce);

    const key = `participation:voter-login:${login.state}`;
    expect(redis.ttls.get(key)).toBe(VOTER_LOGIN_STATE_TTL_SECONDS);
    expect(VOTER_LOGIN_STATE_TTL_SECONDS).toBe(300);
    expect(JSON.parse(redis.values.get(key)!)).toEqual({
      tenantId,
      cycleId,
      returnOrigin: "https://alpha.test",
      returnTo: "https://alpha.test/participation/" + cycleId,
      codeVerifier: login.codeVerifier,
      nonce: login.nonce,
    });

    await expect(store.consume(login.state)).resolves.toEqual({
      tenantId,
      cycleId,
      returnOrigin: "https://alpha.test",
      returnTo: "https://alpha.test/participation/" + cycleId,
      codeVerifier: login.codeVerifier,
      nonce: login.nonce,
    });
    // Single use: a replayed or tampered state answers nothing.
    await expect(store.consume(login.state)).resolves.toBeNull();
    await expect(store.consume("tampered-state")).resolves.toBeNull();
  });

  it("defaults the stored return destination to the validated origin", async () => {
    const redis = new FakeRedis();
    const store = createVoterLoginStateStore(redis.asClient());
    const login = await store.create({
      tenantId,
      cycleId,
      returnOrigin: "https://alpha.test",
    });
    const record = await store.consume(login.state);
    expect(record?.returnTo).toBe("https://alpha.test");
    expect(record?.returnOrigin).toBe("https://alpha.test");
  });
});

describe("exchangeAuthorizationCode", () => {
  it("posts the code grant with PKCE and Basic client authentication and returns the id_token", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => {
      seen.push({ url, init: init! });
      return new Response(
        JSON.stringify({ id_token: "header.payload.signature" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const idToken = await exchangeAuthorizationCode(
      config,
      { code: "auth-code-1", codeVerifier: "verifier-xyz" },
      fetchFn,
    );

    expect(idToken).toBe("header.payload.signature");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://idp.example.test/token");
    const init = seen[0]!.init;
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe(
      `Basic ${Buffer.from("voter-client:test-client-secret").toString("base64")}`,
    );
    expect(headers["content-type"]).toContain(
      "application/x-www-form-urlencoded",
    );
    const body = new URLSearchParams(String(init.body));
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("auth-code-1");
    expect(body.get("redirect_uri")).toBe(config.redirectUri);
    expect(body.get("code_verifier")).toBe("verifier-xyz");
  });

  it("fails generically without echoing the token endpoint response", async () => {
    const fetchFn = async () =>
      new Response(
        JSON.stringify({ error: "invalid_grant", detail: "code-xyz-secret" }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    let message = "";
    try {
      await exchangeAuthorizationCode(
        config,
        { code: "auth-code-1", codeVerifier: "verifier-xyz" },
        fetchFn,
      );
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBeTruthy();
    expect(message).not.toContain("code-xyz-secret");
    expect(message).not.toContain("invalid_grant");
    expect(message).not.toContain(config.clientSecret);
  });

  it("rejects a token response without an id_token", async () => {
    const fetchFn = async () =>
      new Response(JSON.stringify({ access_token: "opaque" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    await expect(
      exchangeAuthorizationCode(
        config,
        { code: "auth-code-1", codeVerifier: "verifier-xyz" },
        fetchFn,
      ),
    ).rejects.toThrow();
  });
});

describe("resolveReturnTo", () => {
  it("accepts a destination on the tenant host and strips any fragment", () => {
    expect(
      resolveReturnTo(
        "https://alpha.test/participation/" + cycleId + "#old",
        "alpha.test",
      ),
    ).toEqual({
      returnTo: "https://alpha.test/participation/" + cycleId,
      returnOrigin: "https://alpha.test",
    });
  });

  it("defaults to the tenant host origin when no destination is given", () => {
    expect(resolveReturnTo(undefined, "alpha.test")).toEqual({
      returnTo: "https://alpha.test",
      returnOrigin: "https://alpha.test",
    });
  });

  it("accepts an explicit port on the tenant host (dev web origin)", () => {
    expect(
      resolveReturnTo(
        "http://alpha.test:3000/participation/" + cycleId,
        "alpha.test",
      ),
    ).toEqual({
      returnTo: "http://alpha.test:3000/participation/" + cycleId,
      returnOrigin: "http://alpha.test:3000",
    });
  });

  it("refuses foreign hosts, userinfo tricks and junk, port or not", () => {
    for (const candidate of [
      "https://evil.test/participation/" + cycleId,
      "https://evil.test:3000/participation/" + cycleId,
      `https://alpha.test@evil.test/participation/${cycleId}`,
      "javascript:alert(1)",
      "not a url",
      "//evil.test/path",
    ]) {
      expect(resolveReturnTo(candidate, "alpha.test"), candidate).toBeNull();
    }
  });
});
