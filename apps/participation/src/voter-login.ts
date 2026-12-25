import { createHash, randomBytes } from "node:crypto";
import type { RedisClient } from "@civitas/service-kit";
import { VotingUnavailableError } from "./voter-identity.ts";

/** Server-side OIDC login configuration for the citizen voting flow. */
export interface VoterLoginConfig {
  authUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
}

/** One issued login attempt: the values bound into the authorize redirect. */
export interface VoterLoginChallenge {
  state: string;
  codeVerifier: string;
  nonce: string;
}

/**
 * The server-side login state record. The callback takes the tenant, the
 * cycle and the return destination only from here — never from query
 * parameters or the callback Host header.
 */
export interface VoterLoginStateRecord {
  tenantId: string;
  cycleId: string;
  returnOrigin: string;
  returnTo: string;
  codeVerifier: string;
  nonce: string;
}

export interface VoterLoginCreateInput {
  tenantId: string;
  cycleId: string;
  returnOrigin: string;
  /** Full validated destination; defaults to `returnOrigin`. */
  returnTo?: string;
}

export interface VoterLoginStateStore {
  create(
    input: VoterLoginCreateInput,
  ): Promise<{ state: string; codeVerifier: string; nonce: string }>;
  consume(state: string): Promise<VoterLoginStateRecord | null>;
}

/** Login attempts stay valid only while the citizen is at the IdP. */
export const VOTER_LOGIN_STATE_TTL_SECONDS = 300;
const LOGIN_STATE_KEY_PREFIX = "participation:voter-login:";

/**
 * Single-use login state in Redis. Consumption is one atomic GETDEL, so a
 * replayed callback can never exchange the same state twice.
 */
export function createVoterLoginStateStore(
  redis: RedisClient | null,
): VoterLoginStateStore {
  return {
    async create(input) {
      if (!redis) throw new VotingUnavailableError();
      const challenge: VoterLoginChallenge = {
        state: randomBytes(32).toString("base64url"),
        codeVerifier: randomBytes(32).toString("base64url"),
        nonce: randomBytes(32).toString("base64url"),
      };
      const record: VoterLoginStateRecord = {
        tenantId: input.tenantId,
        cycleId: input.cycleId,
        returnOrigin: input.returnOrigin,
        returnTo: input.returnTo ?? input.returnOrigin,
        codeVerifier: challenge.codeVerifier,
        nonce: challenge.nonce,
      };
      await redis.set(
        `${LOGIN_STATE_KEY_PREFIX}${challenge.state}`,
        JSON.stringify(record),
        { EX: VOTER_LOGIN_STATE_TTL_SECONDS },
      );
      return challenge;
    },
    async consume(state) {
      if (!redis) throw new VotingUnavailableError();
      const raw = await redis.getDel(`${LOGIN_STATE_KEY_PREFIX}${state}`);
      if (!raw) return null;
      try {
        const record = JSON.parse(raw) as Partial<VoterLoginStateRecord>;
        if (
          typeof record.tenantId !== "string" ||
          typeof record.cycleId !== "string" ||
          typeof record.returnOrigin !== "string" ||
          typeof record.codeVerifier !== "string" ||
          typeof record.nonce !== "string"
        ) {
          return null;
        }
        return {
          tenantId: record.tenantId,
          cycleId: record.cycleId,
          returnOrigin: record.returnOrigin,
          returnTo:
            typeof record.returnTo === "string"
              ? record.returnTo
              : record.returnOrigin,
          codeVerifier: record.codeVerifier,
          nonce: record.nonce,
        };
      } catch {
        return null;
      }
    },
  };
}

/** PKCE S256 challenge for a code verifier. */
export function pkceCodeChallenge(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

/** The IdP authorize redirect carrying state, nonce and the PKCE challenge. */
export function buildAuthorizeUrl(
  config: VoterLoginConfig,
  login: VoterLoginChallenge,
): string {
  const url = new URL(config.authUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("scope", config.scopes.trim() || "openid");
  url.searchParams.set("state", login.state);
  url.searchParams.set("nonce", login.nonce);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set(
    "code_challenge",
    pkceCodeChallenge(login.codeVerifier),
  );
  return url.toString();
}

export type FetchFn = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/**
 * Exchanges the authorization code server-side (form POST, Basic client
 * authentication, PKCE verifier) and returns the id_token. Failures are
 * generic: the token endpoint's response is never echoed into the error.
 */
export async function exchangeAuthorizationCode(
  config: VoterLoginConfig,
  input: { code: string; codeVerifier: string },
  fetchFn: FetchFn = (url, init) => fetch(url, init),
): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: config.redirectUri,
    code_verifier: input.codeVerifier,
  });
  let response: Response;
  try {
    response = await fetchFn(config.tokenUrl, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
  } catch {
    throw new Error("Token exchange failed");
  }
  if (!response.ok) throw new Error("Token exchange failed");
  const payload = (await response.json().catch(() => null)) as {
    id_token?: unknown;
  } | null;
  if (typeof payload?.id_token !== "string" || !payload.id_token) {
    throw new Error("Token exchange failed");
  }
  return payload.id_token;
}

/**
 * Validates the post-login destination against the resolved tenant host.
 * Only an http(s) URL on exactly that host — no userinfo, no explicit port —
 * is accepted, so the callback can never become an open redirect. Any
 * fragment is dropped: the callback appends its own. Shortcut: the tenant
 * host carries no scheme or port, so matching is by hostname; revisit if
 * tenant origins ever gain configured scheme/port values.
 */
export function resolveReturnTo(
  returnTo: string | undefined,
  tenantHost: string,
): { returnTo: string; returnOrigin: string } | null {
  if (!returnTo?.trim()) {
    const returnOrigin = `https://${tenantHost}`;
    return { returnTo: returnOrigin, returnOrigin };
  }
  let url: URL;
  try {
    url = new URL(returnTo);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port) return null;
  if (url.hostname !== tenantHost) return null;
  url.hash = "";
  return { returnTo: url.toString(), returnOrigin: url.origin };
}

/** Appends a login-outcome fragment (nonce or denial) to a stored destination. */
export function withLoginFragment(returnTo: string, fragment: string): string {
  const base = returnTo.split("#")[0]!;
  return `${base}#${fragment}`;
}
