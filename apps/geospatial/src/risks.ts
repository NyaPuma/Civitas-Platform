import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateRiskRequest,
  PublicRisk,
  Risk,
  UpdateRiskRequest,
} from "@civitas/contracts";
import { coordinatesValid, riskLevelFor } from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";

const COLUMNS = `id, name, category, description, probability, severity,
                 exposure, mitigation, status, GeometryType(geometry) AS geometry_type,
                 version, created_at, updated_at`;

interface RiskRow {
  id: string;
  name: string;
  category: Risk["category"];
  description: string | null;
  probability: number;
  severity: number;
  exposure: number;
  mitigation: string | null;
  status: Risk["status"];
  geometry_type: string;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapRisk(row: RiskRow): Risk {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    probability: row.probability,
    severity: row.severity,
    exposure: row.exposure,
    riskLevel: riskLevelFor(row.probability, row.severity, row.exposure),
    mitigation: row.mitigation,
    status: row.status,
    geometryType: row.geometry_type,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listRisks(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Risk>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM risks
                 WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM risks
                WHERE tenant_id = $1
                ORDER BY name ASC, id ASC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapRisk,
    }),
  );
}

export async function createRisk(
  pool: Pool,
  context: TenantContext,
  input: CreateRiskRequest,
): Promise<Risk> {
  if (!coordinatesValid(input.geometry.type, input.geometry.coordinates)) {
    throw new BadRequestError("Invalid geometry coordinates");
  }
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<RiskRow>(
      `INSERT INTO risks
         (tenant_id, name, category, description, probability, severity,
          exposure, mitigation, geometry, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
               ST_SetSRID(ST_GeomFromGeoJSON($9), 4326), $10)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.name,
        input.category,
        input.description ?? null,
        input.probability,
        input.severity,
        input.exposure,
        input.mitigation ?? null,
        JSON.stringify(input.geometry),
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Risk insert returned no row");
    return mapRisk(row);
  });
}

export async function updateRisk(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateRiskRequest,
): Promise<Risk> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{ version: number }>(
      "SELECT version FROM risks WHERE id = $1 AND tenant_id = $2",
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Risk not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Risk was modified by another request");
    }
    const result = await client.query<RiskRow>(
      `UPDATE risks
       SET status = coalesce($3, status),
           mitigation = coalesce($4, mitigation),
           version = version + 1,
           updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND version = $5
       RETURNING ${COLUMNS}`,
      [
        id,
        context.tenantId,
        input.status ?? null,
        input.mitigation ?? null,
        input.expectedVersion,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Risk was modified by another request");
    return mapRisk(row);
  });
}

/** Public read path: only published risks, with geometry for the portal. */
export async function listPublicRisks(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicRisk>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<
        {
          id: string;
          name: string;
          category: PublicRisk["category"];
          probability: number;
          severity: number;
          exposure: number;
          mitigation: string | null;
          geometry_type: string;
          geometry: { type: string; coordinates: unknown[] };
        },
        PublicRisk
      >(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM risks
                   WHERE tenant_id = $1 AND status = 'published'`,
        countParams: [tenantId],
        dataSql: `SELECT id, name, category, probability, severity, exposure,
                         mitigation, GeometryType(geometry) AS geometry_type,
                         ST_AsGeoJSON(geometry)::json AS geometry
                  FROM risks
                  WHERE tenant_id = $1 AND status = 'published'
                  ORDER BY name ASC, id ASC`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          name: row.name,
          category: row.category,
          riskLevel: riskLevelFor(row.probability, row.severity, row.exposure),
          mitigation: row.mitigation,
          geometryType: row.geometry_type,
          geometry: row.geometry as PublicRisk["geometry"],
        }),
      }),
  );
}
