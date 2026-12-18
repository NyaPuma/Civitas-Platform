import { importPKCS8, importSPKI, jwtVerify, SignJWT } from "jose";
import type { FastifyRequest } from "fastify";
import type { AccessTokenClaims, Role } from "@civitas/contracts";
import { accessTokenClaimsSchema } from "@civitas/contracts";
import { UnauthorizedError } from "./errors.ts";

export const ACCESS_COOKIE = "civitas_access";
export const REFRESH_COOKIE = "civitas_refresh";
export const ACCESS_COOKIE_PATH = "/";
export const REFRESH_COOKIE_PATH = "/";

export const AUTH_ISSUER = "civitas-identity";
export const AUTH_AUDIENCE = "civitas";

export interface TokenVerifierOptions {
  publicKeyBase64: string;
  issuer?: string;
  audience?: string;
}

export type TokenVerifier = (token: string) => Promise<AccessTokenClaims>;

export async function createTokenVerifier(
  options: TokenVerifierOptions,
): Promise<TokenVerifier> {
  const pem = Buffer.from(options.publicKeyBase64, "base64").toString("utf8");
  const key = await importSPKI(pem, "EdDSA");
  const issuer = options.issuer ?? AUTH_ISSUER;
  const audience = options.audience ?? AUTH_AUDIENCE;
  return async (token: string) => {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["EdDSA"],
      issuer,
      audience,
    });
    return accessTokenClaimsSchema.parse(payload);
  };
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(raw);
    } catch {
      cookies[name] = raw;
    }
  }
  return cookies;
}

export function cookieValue(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  return parseCookies(cookieHeader)[name] ?? null;
}

export interface CookieOptions {
  maxAgeSeconds?: number;
  secure: boolean;
  httpOnly?: boolean;
  sameSite?: "Lax" | "Strict";
  path?: string;
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieOptions,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? "/"}`,
    `SameSite=${options.sameSite ?? "Lax"}`,
  ];
  if (options.httpOnly ?? true) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  if (options.maxAgeSeconds !== undefined) {
    parts.push(`Max-Age=${options.maxAgeSeconds}`);
    parts.push(
      `Expires=${new Date(Date.now() + options.maxAgeSeconds * 1000).toUTCString()}`,
    );
  }
  return parts.join("; ");
}

export function clearedCookie(name: string, secure: boolean): string {
  return serializeCookie(name, "", { maxAgeSeconds: 0, secure });
}

/** Bearer token from the Authorization header. Cookie auth is only for the BFF/gateway. */
export function bearerToken(
  authorizationHeader: string | undefined,
): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  return match?.[1] ?? null;
}

export function accessTokenFromRequest(request: FastifyRequest): string | null {
  return (
    bearerToken(request.headers.authorization) ??
    cookieValue(request.headers.cookie, ACCESS_COOKIE)
  );
}

export async function authenticateRequest(
  request: FastifyRequest,
  verifyToken: TokenVerifier,
): Promise<AccessTokenClaims> {
  const token = accessTokenFromRequest(request);
  if (!token) throw new UnauthorizedError();
  try {
    return await verifyToken(token);
  } catch {
    throw new UnauthorizedError("Invalid or expired token");
  }
}

/**
 * Bearer-only authentication for API endpoints that must not be reachable
 * through browser cookies (avoids CSRF surface for mutations).
 */
export async function authenticateBearer(
  request: FastifyRequest,
  verifyToken: TokenVerifier,
): Promise<AccessTokenClaims> {
  const token = bearerToken(request.headers.authorization);
  if (!token) throw new UnauthorizedError();
  try {
    return await verifyToken(token);
  } catch {
    throw new UnauthorizedError("Invalid or expired token");
  }
}

export interface AccessTokenInput {
  userId: string;
  tenantId: string;
  sessionId: string;
  role: Role;
  permissions: readonly string[];
}

export interface SignedAccessToken {
  token: string;
  expiresAt: Date;
}

export type AccessTokenSigner = (
  input: AccessTokenInput,
) => Promise<SignedAccessToken>;

export async function createAccessTokenSigner(
  privateKeyBase64: string,
  ttlSeconds: number,
): Promise<AccessTokenSigner> {
  const pem = Buffer.from(privateKeyBase64, "base64").toString("utf8");
  const key = await importPKCS8(pem, "EdDSA");
  return async (input) => {
    const now = Math.floor(Date.now() / 1000);
    const exp = now + ttlSeconds;
    const token = await new SignJWT({
      tid: input.tenantId,
      sid: input.sessionId,
      role: input.role,
      perms: [...input.permissions],
    })
      .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
      .setSubject(input.userId)
      .setIssuer(AUTH_ISSUER)
      .setAudience(AUTH_AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(exp)
      .sign(key);
    return { token, expiresAt: new Date(exp * 1000) };
  };
}
