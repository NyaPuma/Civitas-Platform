import { z } from "zod";
import type { Pool } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  CreateIncidentRequest,
  Incident,
  ListIncidentsQuery,
  ListIncidentsResponse,
  UpdateIncidentRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";
import { buildIncidentEvent } from "./events.ts";

export interface RequestContext extends TenantContext {
  correlationId: string;
}

interface IncidentRow {
  id: string;
  title: string;
  description: string | null;
  type: Incident["type"];
  severity: Incident["severity"];
  status: Incident["status"];
  location: string | null;
  version: number;
  occurred_at: Date;
  created_at: Date;
  updated_at: Date;
}

function mapIncident(row: IncidentRow): Incident {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    type: row.type,
    severity: row.severity,
    status: row.status,
    location: row.location,
    version: row.version,
    occurredAt: row.occurred_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const cursorSchema = z.object({
  createdAt: z.string().datetime(),
  id: z.string().uuid(),
});

export function encodeCursor(value: { createdAt: string; id: string }): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function decodeCursor(raw: string): { createdAt: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return cursorSchema.parse(parsed);
  } catch {
    throw new BadRequestError("Invalid pagination cursor");
  }
}

const COLUMNS = `id, title, description, type, severity, status, location,
                 version, occurred_at, created_at, updated_at`;

export async function listIncidents(
  pool: Pool,
  context: RequestContext,
  query: ListIncidentsQuery,
): Promise<ListIncidentsResponse> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      if (query.updatedSince) {
        const result = await client.query<IncidentRow>(
          `SELECT ${COLUMNS} FROM incidents
           WHERE tenant_id = $1 AND updated_at > $2::timestamptz
           ORDER BY updated_at ASC, id ASC
           LIMIT $3`,
          [context.tenantId, query.updatedSince, query.limit],
        );
        return { items: result.rows.map(mapIncident), nextCursor: null };
      }
      const values: unknown[] = [context.tenantId];
      let where = "tenant_id = $1";
      if (query.cursor) {
        const cursor = decodeCursor(query.cursor);
        values.push(cursor.createdAt, cursor.id);
        where += " AND (created_at, id) < ($2::timestamptz, $3::uuid)";
      }
      values.push(query.limit + 1);
      const result = await client.query<IncidentRow>(
        `SELECT ${COLUMNS} FROM incidents
         WHERE ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT $${values.length}`,
        values,
      );
      const hasMore = result.rows.length > query.limit;
      const rows = hasMore ? result.rows.slice(0, query.limit) : result.rows;
      const last = rows[rows.length - 1];
      return {
        items: rows.map(mapIncident),
        nextCursor:
          hasMore && last
            ? encodeCursor({
                createdAt: last.created_at.toISOString(),
                id: last.id,
              })
            : null,
      };
    },
  );
}

export async function getIncident(
  pool: Pool,
  context: RequestContext,
  id: string,
): Promise<Incident> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const result = await client.query<IncidentRow>(
        `SELECT ${COLUMNS} FROM incidents WHERE id = $1 AND tenant_id = $2`,
        [id, context.tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Incident not found");
      return mapIncident(row);
    },
  );
}

export async function createIncident(
  pool: Pool,
  context: RequestContext,
  input: CreateIncidentRequest,
): Promise<Incident> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const result = await client.query<IncidentRow>(
        `INSERT INTO incidents
           (tenant_id, title, description, type, severity, location, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING ${COLUMNS}`,
        [
          context.tenantId,
          input.title,
          input.description ?? null,
          input.type,
          input.severity,
          input.location ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Incident insert returned no row");
      const incident = mapIncident(row);
      const event = buildIncidentEvent({
        eventType: "operations.incident.created",
        tenantId: context.tenantId,
        actorId: context.userId,
        incident,
        correlationId: context.correlationId,
      });
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, event.eventType, event],
      );
      return incident;
    },
  );
}

export async function updateIncident(
  pool: Pool,
  context: RequestContext,
  id: string,
  input: UpdateIncidentRequest,
): Promise<Incident> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const existing = await client.query<{ version: number }>(
        "SELECT version FROM incidents WHERE id = $1 AND tenant_id = $2",
        [id, context.tenantId],
      );
      const current = existing.rows[0];
      if (!current) throw new NotFoundError("Incident not found");
      if (current.version !== input.expectedVersion) {
        throw new ConflictError("Incident was modified by another request");
      }
      const result = await client.query<IncidentRow>(
        `UPDATE incidents
         SET status = $3, version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND version = $4
         RETURNING ${COLUMNS}`,
        [id, context.tenantId, input.status, input.expectedVersion],
      );
      const row = result.rows[0];
      if (!row) throw new ConflictError("Incident was modified by another request");
      const incident = mapIncident(row);
      const event = buildIncidentEvent({
        eventType: "operations.incident.updated",
        tenantId: context.tenantId,
        actorId: context.userId,
        incident,
        correlationId: context.correlationId,
        changedFields: ["status"],
      });
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, event.eventType, event],
      );
      return incident;
    },
  );
}
