import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  authenticateBearer,
  ForbiddenError,
  hashPassword,
  NotFoundError,
  UnauthorizedError,
  verifyPassword,
  type AccessTokenSigner,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  createApiClientRequestSchema,
  oauthTokenRequestSchema,
  type ApiClient,
} from "@civitas/contracts";
import { loadSessionUser } from "../principal.ts";
import { assertOriginAllowed } from "../principal.ts";
import type { IdentityConfig } from "../config.ts";

export interface ApiClientRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  signAccessToken: AccessTokenSigner;
  config: IdentityConfig;
}

interface ApiClientRow {
  id: string;
  tenant_id: string;
  name: string;
  client_id: string;
  scopes: unknown;
  status: ApiClient["status"];
  last_used_at: Date | null;
  created_at: Date;
}

function mapClient(row: ApiClientRow): ApiClient {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    clientId: row.client_id,
    scopes: Array.isArray(row.scopes)
      ? row.scopes.filter((s): s is string => typeof s === "string")
      : [],
    status: row.status,
    lastUsedAt: row.last_used_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

const COLUMNS = `id, tenant_id, name, client_id, scopes, status, last_used_at, created_at`;

function newClientSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function registerApiClientRoutes(
  app: FastifyInstance,
  deps: ApiClientRouteDeps,
): void {
  const { pool, verifyToken, signAccessToken, config } = deps;

  async function requireTenantAdmin(request: Parameters<typeof authenticateBearer>[0]) {
    const claims = await authenticateBearer(request, verifyToken);
    const sessionUser = await loadSessionUser(pool, claims.sub, claims.tid);
    if (!sessionUser || sessionUser.role !== "tenant_admin") {
      throw new ForbiddenError("Tenant administrator required");
    }
    return { claims, sessionUser };
  }

  app.get("/api-clients", async (request, reply) => {
    const { sessionUser } = await requireTenantAdmin(request);
    const result = await pool.query<ApiClientRow>(
      `SELECT ${COLUMNS} FROM api_clients WHERE tenant_id = $1 ORDER BY created_at DESC, id`,
      [sessionUser.tenantId],
    );
    return reply.code(200).send({ items: result.rows.map(mapClient) });
  });

  app.post("/api-clients", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const { claims, sessionUser } = await requireTenantAdmin(request);
    const body = createApiClientRequestSchema.parse(request.body);
    const clientSecret = newClientSecret();
    const secretHash = await hashPassword(clientSecret);
    const result = await pool.query<ApiClientRow>(
      `INSERT INTO api_clients (tenant_id, name, client_id, client_secret_hash, scopes, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING ${COLUMNS}`,
      [
        sessionUser.tenantId,
        body.name,
        `civ_${randomBytes(16).toString("base64url")}`,
        secretHash,
        JSON.stringify(body.scopes),
        claims.sub,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("API client insert returned no row");
    return reply.code(201).send({ ...mapClient(row), clientSecret });
  });

  app.post("/api-clients/:id/rotate", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const { sessionUser } = await requireTenantAdmin(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const clientSecret = newClientSecret();
    const secretHash = await hashPassword(clientSecret);
    const result = await pool.query<ApiClientRow>(
      `UPDATE api_clients SET client_secret_hash = $3
       WHERE id = $1 AND tenant_id = $2 AND status = 'active'
       RETURNING ${COLUMNS}`,
      [id, sessionUser.tenantId, secretHash],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("API client not found");
    return reply.code(200).send({ ...mapClient(row), clientSecret });
  });

  app.patch(
    "/api-clients/:id",
    async (request, reply) => {
      const { sessionUser } = await requireTenantAdmin(request);
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = z
        .object({ status: z.enum(["active", "disabled"]) })
        .parse(request.body);
      const result = await pool.query<ApiClientRow>(
        `UPDATE api_clients SET status = $3
         WHERE id = $1 AND tenant_id = $2
         RETURNING ${COLUMNS}`,
        [id, sessionUser.tenantId, body.status],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("API client not found");
      return reply.code(200).send(mapClient(row));
    },
  );

  app.post("/oauth/token", async (request, reply) => {
    const body = oauthTokenRequestSchema.parse(request.body);
    const result = await pool.query<ApiClientRow & { client_secret_hash: string }>(
      `SELECT ${COLUMNS}, client_secret_hash FROM api_clients WHERE client_id = $1`,
      [body.clientId],
    );
    const client = result.rows[0];
    const valid = client
      ? await verifyPassword(body.clientSecret, client.client_secret_hash)
      : false;
    if (!client || client.status !== "active" || !valid) {
      throw new UnauthorizedError("Invalid client credentials");
    }
    const tenant = await pool.query<{ status: string }>(
      "SELECT status FROM tenants WHERE id = $1",
      [client.tenant_id],
    );
    if (tenant.rows[0]?.status !== "active") {
      throw new UnauthorizedError("Tenant is suspended");
    }
    const granted = mapClient(client).scopes;
    const requested = body.scope
      ? body.scope.split(/\s+/).filter(Boolean)
      : granted;
    const scopes = requested.filter((scope) => granted.includes(scope));
    const access = await signAccessToken({
      userId: client.id,
      tenantId: client.tenant_id,
      sessionId: client.id,
      role: "viewer",
      permissions: scopes,
    });
    await pool.query("UPDATE api_clients SET last_used_at = now() WHERE id = $1", [
      client.id,
    ]);
    const expiresIn = Math.max(
      1,
      Math.floor((access.expiresAt.getTime() - Date.now()) / 1000),
    );
    return reply.code(200).header("cache-control", "no-store").send({
      accessToken: access.token,
      tokenType: "Bearer",
      expiresIn,
      scope: scopes.join(" "),
    });
  });
}
