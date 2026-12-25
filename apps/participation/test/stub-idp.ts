import { createHash, randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

/** Identity the stub signs into id_tokens; claims are the token's custom claims. */
export interface StubIdpIdentity {
  subject: string;
  claims?: Record<string, unknown>;
}

export interface StubIdpOptions {
  clientId?: string;
  clientSecret?: string;
  /** Token audience; defaults to the client id, like a typical IdP client. */
  audience?: string;
}

export interface StubIdp {
  baseUrl: string;
  issuer: string;
  jwksUrl: string;
  authUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  audience: string;
  kid: string;
  /** Chooses the identity the next authorize redirect binds to its code. */
  setIdentity(identity: StubIdpIdentity): void;
  /**
   * Validates a login redirect produced by the service (state, nonce and
   * PKCE S256 present) and returns the authorize URL to fetch.
   */
  authorizeUrl(loginRedirect: string): string;
  /** Mints a signed id_token directly, for assertion-endpoint tests. */
  signIdToken(
    identity: StubIdpIdentity,
    options?: { nonce?: string },
  ): Promise<string>;
  close(): Promise<void>;
}

interface PendingCode {
  identity: StubIdpIdentity;
  nonce: string;
  challenge: string;
  redirectUri: string;
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

/**
 * Local stand-in IdP for voter-login integration tests: a JWKS endpoint, an
 * authorize endpoint that redirects back with a single-use code (verifying
 * the PKCE challenge at exchange time), and a token endpoint issuing signed
 * id_tokens for the identity chosen with `setIdentity`.
 */
export async function startStubIdp(
  options: StubIdpOptions = {},
): Promise<StubIdp> {
  const clientId = options.clientId ?? "voter-client";
  const clientSecret = options.clientSecret ?? "stub-client-secret";
  const audience = options.audience ?? clientId;
  const kid = "stub-key-1";
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);

  let currentIdentity: StubIdpIdentity = { subject: "stub-user", claims: {} };
  const pendingCodes = new Map<string, PendingCode>();

  let baseUrl = "";

  async function sign(
    identity: StubIdpIdentity,
    nonce?: string,
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      ...(identity.claims ?? {}),
      ...(nonce === undefined ? {} : { nonce }),
    })
      .setProtectedHeader({ alg: "RS256", kid })
      .setSubject(identity.subject)
      .setIssuer(baseUrl)
      .setAudience(audience)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(privateKey);
  }

  const server: Server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/jwks") {
        json(response, 200, {
          keys: [{ ...publicJwk, kid, alg: "RS256", use: "sig" }],
        });
        return;
      }
      if (url.pathname === "/authorize" && request.method === "GET") {
        const params = url.searchParams;
        const redirectUri = params.get("redirect_uri");
        const state = params.get("state");
        const nonce = params.get("nonce");
        const challenge = params.get("code_challenge");
        const valid =
          params.get("response_type") === "code" &&
          params.get("client_id") === clientId &&
          params.get("code_challenge_method") === "S256" &&
          redirectUri &&
          state &&
          nonce &&
          challenge;
        if (!valid) {
          json(response, 400, { error: "invalid_request" });
          return;
        }
        const code = randomBytes(24).toString("base64url");
        pendingCodes.set(code, {
          identity: {
            subject: currentIdentity.subject,
            claims: { ...(currentIdentity.claims ?? {}) },
          },
          nonce: nonce!,
          challenge: challenge!,
          redirectUri: redirectUri!,
        });
        const back = new URL(redirectUri!);
        back.searchParams.set("code", code);
        back.searchParams.set("state", state!);
        response.writeHead(302, { location: back.toString() });
        response.end();
        return;
      }
      if (url.pathname === "/token" && request.method === "POST") {
        const expectedAuth = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
        if (request.headers.authorization !== expectedAuth) {
          json(response, 401, { error: "invalid_client" });
          return;
        }
        const form = new URLSearchParams(await readBody(request));
        const code = form.get("code") ?? "";
        const pending = pendingCodes.get(code);
        // Codes are single-use whatever happens next.
        pendingCodes.delete(code);
        if (!pending || form.get("grant_type") !== "authorization_code") {
          json(response, 400, { error: "invalid_grant" });
          return;
        }
        const verifier = form.get("code_verifier") ?? "";
        const actualChallenge = createHash("sha256")
          .update(verifier)
          .digest("base64url");
        if (actualChallenge !== pending.challenge) {
          json(response, 400, { error: "invalid_grant" });
          return;
        }
        if (
          form.get("redirect_uri") &&
          form.get("redirect_uri") !== pending.redirectUri
        ) {
          json(response, 400, { error: "invalid_grant" });
          return;
        }
        json(response, 200, {
          access_token: "stub-access-token",
          token_type: "Bearer",
          expires_in: 300,
          id_token: await sign(pending.identity, pending.nonce),
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    } catch {
      json(response, 500, { error: "stub_error" });
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    issuer: baseUrl,
    jwksUrl: `${baseUrl}/jwks`,
    authUrl: `${baseUrl}/authorize`,
    tokenUrl: `${baseUrl}/token`,
    clientId,
    clientSecret,
    audience,
    kid,
    setIdentity(identity) {
      currentIdentity = identity;
    },
    authorizeUrl(loginRedirect) {
      const url = new URL(loginRedirect);
      for (const param of [
        "response_type",
        "client_id",
        "redirect_uri",
        "state",
        "nonce",
        "code_challenge",
        "code_challenge_method",
      ]) {
        if (!url.searchParams.get(param)) {
          throw new Error(`Stub IdP: login redirect is missing ${param}`);
        }
      }
      if (url.searchParams.get("code_challenge_method") !== "S256") {
        throw new Error("Stub IdP: login redirect must use PKCE S256");
      }
      return url.toString();
    },
    signIdToken(identity, signOptions) {
      return sign(identity, signOptions?.nonce);
    },
    close() {
      server.closeAllConnections();
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}
