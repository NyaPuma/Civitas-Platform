import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  authenticateBearer,
  ForbiddenError,
  NotFoundError,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  createPrivacyRequestSchema,
  updatePrivacyRequestSchema,
  type PrivacyRequest,
} from "@civitas/contracts";
import { loadSessionUser } from "../principal.ts";

export interface PrivacyRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

interface PrivacyRow {
  id: string;
  tenant_id: string;
  kind: PrivacyRequest["kind"];
  subject_email: string;
  status: PrivacyRequest["status"];
  notes: string | null;
  due_at: Date;
  created_at: Date;
  updated_at: Date;
}

function mapRequest(row: PrivacyRow): PrivacyRequest {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    kind: row.kind,
    subjectEmail: row.subject_email,
    status: row.status,
    notes: row.notes,
    dueAt: row.due_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const COLUMNS = `id, tenant_id, kind, subject_email, status, notes, due_at, created_at, updated_at`;

export function registerPrivacyRoutes(
  app: FastifyInstance,
  deps: PrivacyRouteDeps,
): void {
  const { pool, verifyToken } = deps;

  async function requireTenantAdmin(request: Parameters<typeof authenticateBearer>[0]) {
    const claims = await authenticateBearer(request, verifyToken);
    const sessionUser = await loadSessionUser(pool, claims.sub, claims.tid);
    if (!sessionUser || sessionUser.role !== "tenant_admin") {
      throw new ForbiddenError("Tenant administrator required");
    }
    return { claims, sessionUser };
  }

  app.get("/privacy-requests", async (request, reply) => {
    const { sessionUser } = await requireTenantAdmin(request);
    const result = await pool.query<PrivacyRow>(
      `SELECT ${COLUMNS} FROM privacy_requests
       WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200`,
      [sessionUser.tenantId],
    );
    return reply.code(200).send({ items: result.rows.map(mapRequest) });
  });

  app.post("/privacy-requests", async (request, reply) => {
    const { claims, sessionUser } = await requireTenantAdmin(request);
    const body = createPrivacyRequestSchema.parse(request.body);
    const result = await pool.query<PrivacyRow>(
      `INSERT INTO privacy_requests (tenant_id, kind, subject_email, notes, requested_by)
       VALUES ($1, $2, lower($3), $4, $5) RETURNING ${COLUMNS}`,
      [
        sessionUser.tenantId,
        body.kind,
        body.subjectEmail,
        body.notes ?? null,
        claims.sub,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Privacy request insert returned no row");
    return reply.code(201).send(mapRequest(row));
  });

  app.patch(
    "/privacy-requests/:id",
    async (request, reply) => {
      const { sessionUser } = await requireTenantAdmin(request);
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = updatePrivacyRequestSchema.parse(request.body);
      const result = await pool.query<PrivacyRow>(
        `UPDATE privacy_requests
         SET status = $3,
             notes = CASE WHEN $4::boolean THEN $5 ELSE notes END,
             updated_at = now()
         WHERE id = $1 AND tenant_id = $2
         RETURNING ${COLUMNS}`,
        [
          id,
          sessionUser.tenantId,
          body.status,
          body.notes !== undefined,
          body.notes ?? null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Privacy request not found");
      return reply.code(200).send(mapRequest(row));
    },
  );
}
