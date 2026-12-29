import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  PublicServiceStatus,
  ServiceStatusReport,
  UpsertServiceStatusRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";

const COLUMNS = `id, service_key, label, status, note, version, updated_at`;

interface StatusRow {
  id: string;
  service_key: string;
  label: string;
  status: ServiceStatusReport["status"];
  note: string | null;
  version: number;
  updated_at: Date;
}

function mapStatus(row: StatusRow): ServiceStatusReport {
  return {
    id: row.id,
    serviceKey: row.service_key,
    label: row.label,
    status: row.status,
    note: row.note,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function upsertServiceStatus(
  pool: Pool,
  context: TenantContext,
  input: UpsertServiceStatusRequest,
): Promise<ServiceStatusReport> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const result = await client.query<StatusRow>(
        `INSERT INTO service_status_reports
           (tenant_id, service_key, label, status, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, service_key) DO UPDATE
           SET label = EXCLUDED.label, status = EXCLUDED.status, note = EXCLUDED.note,
               version = service_status_reports.version + 1, updated_at = now()
         RETURNING ${COLUMNS}`,
        [
          context.tenantId,
          input.serviceKey,
          input.label,
          input.status,
          input.note ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Service status insert returned no row");
      return mapStatus(row);
    },
  );
}

export async function listServiceStatuses(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<ServiceStatusReport>> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    (client) =>
      paginatedQuery(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM service_status_reports WHERE tenant_id = $1`,
        countParams: [context.tenantId],
        dataSql: `SELECT ${COLUMNS} FROM service_status_reports WHERE tenant_id = $1
                  ORDER BY label, service_key`,
        dataParams: [context.tenantId],
        params,
        mapRow: mapStatus,
      }),
  );
}

export async function listPublicServiceStatus(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicServiceStatus>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<StatusRow, PublicServiceStatus>(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM service_status_reports WHERE tenant_id = $1`,
        countParams: [tenantId],
        dataSql: `SELECT ${COLUMNS} FROM service_status_reports WHERE tenant_id = $1
                  ORDER BY label, service_key`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          serviceKey: row.service_key,
          label: row.label,
          status: row.status,
          note: row.note,
          updatedAt: row.updated_at.toISOString(),
        }),
      }),
  );
}
