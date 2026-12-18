import { z } from "zod";
import type { Pool } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type { TenantContext } from "@civitas/tenancy";
import { decodeCursor, encodeCursor } from "@civitas/service-kit";
import type { AuditEvent } from "@civitas/contracts";

export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(300).optional(),
  eventType: z.string().max(120).optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

interface AuditRow {
  id: string;
  event_id: string;
  event_type: string;
  actor_type: string;
  actor_id: string;
  aggregate_type: string;
  aggregate_id: string;
  aggregate_version: number;
  occurred_at: Date;
  recorded_at: Date;
}

/** Tenant-scoped read model over the audit projection (RLS enforced). */
export async function listAuditEvents(
  pool: Pool,
  context: TenantContext,
  query: AuditQuery,
): Promise<{ items: AuditEvent[]; nextCursor: string | null }> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const values: unknown[] = [context.tenantId];
      let where = "tenant_id = $1";
      if (query.eventType) {
        values.push(query.eventType);
        where += ` AND event_type = $${values.length}`;
      }
      if (query.cursor) {
        const cursor = decodeCursor(query.cursor);
        values.push(cursor.createdAt, cursor.id);
        where += ` AND (recorded_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`;
      }
      values.push(query.limit + 1);
      const result = await client.query<AuditRow>(
        `SELECT id, event_id, event_type, actor_type, actor_id,
                aggregate_type, aggregate_id, aggregate_version,
                occurred_at, recorded_at
         FROM audit_events
         WHERE ${where}
         ORDER BY recorded_at DESC, id DESC
         LIMIT $${values.length}`,
        values,
      );
      const hasMore = result.rows.length > query.limit;
      const rows = hasMore ? result.rows.slice(0, query.limit) : result.rows;
      const last = rows[rows.length - 1];
      return {
        items: rows.map((row) => ({
          id: row.id,
          eventId: row.event_id,
          eventType: row.event_type,
          actorType: row.actor_type,
          actorId: row.actor_id,
          aggregateType: row.aggregate_type,
          aggregateId: row.aggregate_id,
          aggregateVersion: row.aggregate_version,
          occurredAt: row.occurred_at.toISOString(),
          recordedAt: row.recorded_at.toISOString(),
        })),
        nextCursor:
          hasMore && last
            ? encodeCursor({
                createdAt: last.recorded_at.toISOString(),
                id: last.id,
              })
            : null,
      };
    },
  );
}
