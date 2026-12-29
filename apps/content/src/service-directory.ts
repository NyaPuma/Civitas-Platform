import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  ServiceDirectoryEntry,
  UpsertServiceDirectoryRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";

const COLUMNS = `service_key, requirements, fee_text, deadline_text, hours_text,
                  submission_href, version, updated_at`;

interface DirectoryRow {
  service_key: string;
  requirements: string | null;
  fee_text: string | null;
  deadline_text: string | null;
  hours_text: string | null;
  submission_href: string | null;
  version: number;
  updated_at: Date;
}

function mapEntry(row: DirectoryRow): ServiceDirectoryEntry {
  return {
    serviceKey: row.service_key,
    requirements: row.requirements,
    feeText: row.fee_text,
    deadlineText: row.deadline_text,
    hoursText: row.hours_text,
    submissionHref: row.submission_href,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function upsertServiceDirectoryEntry(
  pool: Pool,
  context: TenantContext,
  input: UpsertServiceDirectoryRequest,
): Promise<ServiceDirectoryEntry> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const result = await client.query<DirectoryRow>(
        `INSERT INTO service_directory_entries
           (tenant_id, service_key, requirements, fee_text, deadline_text, hours_text, submission_href, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id, service_key) DO UPDATE
           SET requirements = EXCLUDED.requirements, fee_text = EXCLUDED.fee_text,
               deadline_text = EXCLUDED.deadline_text, hours_text = EXCLUDED.hours_text,
               submission_href = EXCLUDED.submission_href,
               version = service_directory_entries.version + 1, updated_at = now()
         RETURNING ${COLUMNS}`,
        [
          context.tenantId,
          input.serviceKey,
          input.requirements ?? null,
          input.feeText ?? null,
          input.deadlineText ?? null,
          input.hoursText ?? null,
          input.submissionHref ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Service directory insert returned no row");
      return mapEntry(row);
    },
  );
}

export async function listServiceDirectory(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<ServiceDirectoryEntry>> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    (client) =>
      paginatedQuery(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM service_directory_entries WHERE tenant_id = $1`,
        countParams: [context.tenantId],
        dataSql: `SELECT ${COLUMNS} FROM service_directory_entries WHERE tenant_id = $1
                  ORDER BY service_key`,
        dataParams: [context.tenantId],
        params,
        mapRow: mapEntry,
      }),
  );
}

export async function listPublicServiceDirectory(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<ServiceDirectoryEntry>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<DirectoryRow, ServiceDirectoryEntry>(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM service_directory_entries WHERE tenant_id = $1`,
        countParams: [tenantId],
        dataSql: `SELECT ${COLUMNS} FROM service_directory_entries WHERE tenant_id = $1
                  ORDER BY service_key`,
        dataParams: [tenantId],
        params,
        mapRow: mapEntry,
      }),
  );
}
