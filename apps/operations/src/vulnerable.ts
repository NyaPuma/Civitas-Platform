import type { Pool } from "@civitas/db";
import {
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateVulnerableContactRequest,
  VulnerableContact,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  decryptField,
  encryptField,
  ServiceUnavailableError,
} from "@civitas/service-kit";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

const COLUMNS = `id, display_name, parish, contact_enc, legal_basis, evacuation_plan_enc, version, created_at, updated_at`;

interface VulnerableRow {
  id: string;
  display_name: string;
  parish: string | null;
  contact_enc: string;
  legal_basis: string;
  evacuation_plan_enc: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function requireKey(keyBase64: string): string {
  if (!keyBase64) {
    throw new ServiceUnavailableError(
      "Sensitive registers require FIELD_ENCRYPTION_KEY_BASE64 on this deployment",
    );
  }
  return keyBase64;
}

function mapContact(row: VulnerableRow, keyBase64: string): VulnerableContact {
  return {
    id: row.id,
    displayName: row.display_name,
    parish: row.parish,
    contact: decryptField(row.contact_enc, keyBase64),
    legalBasis: row.legal_basis,
    evacuationPlan: row.evacuation_plan_enc
      ? decryptField(row.evacuation_plan_enc, keyBase64)
      : null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createVulnerableContact(
  pool: Pool,
  context: TenantContext,
  keyBase64: string,
  input: CreateVulnerableContactRequest,
): Promise<VulnerableContact> {
  const key = requireKey(keyBase64);
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<VulnerableRow>(
      `INSERT INTO vulnerable_contacts
         (tenant_id, display_name, parish, contact_enc, legal_basis, evacuation_plan_enc, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.displayName,
        input.parish ?? null,
        encryptField(input.contact, key),
        input.legalBasis,
        input.evacuationPlan ? encryptField(input.evacuationPlan, key) : null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Vulnerable contact insert returned no row");
    return mapContact(row, key);
  });
}

export async function listVulnerableContacts(
  pool: Pool,
  context: TenantContext,
  keyBase64: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<VulnerableContact>> {
  const key = requireKey(keyBase64);
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM vulnerable_contacts WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM vulnerable_contacts
                WHERE tenant_id = $1 ORDER BY parish, display_name, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: (row: VulnerableRow) => mapContact(row, key),
    }),
  );
}
