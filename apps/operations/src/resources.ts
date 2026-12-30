import type { Pool } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  CreateResourceRequest,
  ListResourcesQuery,
  ListResourcesResponse,
  Resource,
  UpdateResourceRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";
import { decodeCursor, encodeCursor } from "@civitas/service-kit";
import { buildResourceEvent } from "./events.ts";

const RESOURCE_COLUMNS = `id, name, kind, category, status, quantity, location,
                           notes, ST_X(geometry) AS geometry_lon,
                           ST_Y(geometry) AS geometry_lat, location_updated_at,
                           version, created_at, updated_at`;

interface ResourceRow {
  id: string;
  name: string;
  kind: Resource["kind"];
  category: string;
  status: Resource["status"];
  quantity: number;
  location: string | null;
  notes: string | null;
  geometry_lon: number | null;
  geometry_lat: number | null;
  location_updated_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapResource(row: ResourceRow): Resource {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    category: row.category,
    status: row.status,
    quantity: row.quantity,
    location: row.location,
    notes: row.notes,
    geometry:
      row.geometry_lon !== null && row.geometry_lat !== null
        ? { lon: row.geometry_lon, lat: row.geometry_lat }
        : null,
    locationUpdatedAt: row.location_updated_at?.toISOString() ?? null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface ResourceContext extends TenantContext {
  correlationId: string;
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listResources(
  pool: Pool,
  context: TenantContext,
  query: ListResourcesQuery,
): Promise<ListResourcesResponse> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const values: unknown[] = [context.tenantId];
    let where = "tenant_id = $1";
    if (query.kind) {
      values.push(query.kind);
      where += ` AND kind = $${values.length}`;
    }
    if (query.status) {
      values.push(query.status);
      where += ` AND status = $${values.length}`;
    }
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      values.push(cursor.createdAt, cursor.id);
      where += ` AND (created_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`;
    }
    values.push(query.limit + 1);
    const result = await client.query<ResourceRow>(
      `SELECT ${RESOURCE_COLUMNS} FROM resources
       WHERE ${where}
       ORDER BY created_at DESC, id DESC
       LIMIT $${values.length}`,
      values,
    );
    const hasMore = result.rows.length > query.limit;
    const rows = hasMore ? result.rows.slice(0, query.limit) : result.rows;
    const last = rows[rows.length - 1];
    return {
      items: rows.map(mapResource),
      nextCursor:
        hasMore && last
          ? encodeCursor({ createdAt: last.created_at.toISOString(), id: last.id })
          : null,
    };
  });
}

export async function createResource(
  pool: Pool,
  context: ResourceContext,
  input: CreateResourceRequest,
): Promise<Resource> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<ResourceRow>(
      `INSERT INTO resources
         (tenant_id, name, kind, category, quantity, location, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${RESOURCE_COLUMNS}`,
      [
        context.tenantId,
        input.name,
        input.kind,
        input.category,
        input.quantity,
        input.location ?? null,
        input.notes ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Resource insert returned no row");
    const resource = mapResource(row);
    const event = buildResourceEvent({
      eventType: "operations.resource.created",
      tenantId: context.tenantId,
      actorId: context.userId,
      resource,
      correlationId: context.correlationId,
    });
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return resource;
  });
}

export async function updateResource(
  pool: Pool,
  context: ResourceContext,
  id: string,
  input: UpdateResourceRequest,
): Promise<Resource> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{ version: number }>(
      "SELECT version FROM resources WHERE id = $1 AND tenant_id = $2",
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Resource not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Resource was modified by another request");
    }
    const result = await client.query<ResourceRow>(
      `UPDATE resources
       SET status = $3, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND version = $4
       RETURNING ${RESOURCE_COLUMNS}`,
      [id, context.tenantId, input.status, input.expectedVersion],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Resource was modified by another request");
    const resource = mapResource(row);
    const event = buildResourceEvent({
      eventType: "operations.resource.updated",
      tenantId: context.tenantId,
      actorId: context.userId,
      resource,
      correlationId: context.correlationId,
      changedFields: ["status"],
    });
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return resource;
  });
}

export async function updateResourceLocation(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { lon: number; lat: number },
): Promise<Resource> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<ResourceRow>(
      `UPDATE resources
       SET geometry = ST_SetSRID(ST_MakePoint($3::float8, $4::float8), 4326),
           location_updated_at = now(), version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${RESOURCE_COLUMNS}`,
      [id, context.tenantId, input.lon, input.lat],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Resource not found");
    return mapResource(row);
  });
}
