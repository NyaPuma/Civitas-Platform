import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  CreateEventRequest,
  EventItem,
  PublicEvent,
  UpdateEventRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, title, body, category, starts_at, ends_at, place_label,
                  ST_X(geometry) AS geometry_lon, ST_Y(geometry) AS geometry_lat,
                  status, version, created_at, updated_at`;

interface EventRow {
  id: string;
  title: string;
  body: string;
  category: EventItem["category"];
  starts_at: Date;
  ends_at: Date;
  place_label: string | null;
  geometry_lon: number | null;
  geometry_lat: number | null;
  status: EventItem["status"];
  version: number;
  created_at: Date;
  updated_at: Date;
}

function geometry(row: EventRow): EventItem["geometry"] {
  if (row.geometry_lon === null || row.geometry_lat === null) return null;
  return { lon: Number(row.geometry_lon), lat: Number(row.geometry_lat) };
}

function mapEvent(row: EventRow): EventItem {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    category: row.category,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    placeLabel: row.place_label,
    geometry: geometry(row),
    status: row.status,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listEvents(
  pool: Pool,
  context: TenantContext,
): Promise<EventItem[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<EventRow>(
      `SELECT ${COLUMNS} FROM events
       WHERE tenant_id = $1
       ORDER BY starts_at ASC, id ASC
       LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map(mapEvent);
  });
}

export async function createEvent(
  pool: Pool,
  context: TenantContext,
  input: CreateEventRequest,
): Promise<EventItem> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<EventRow>(
      `INSERT INTO events
         (tenant_id, title, body, category, starts_at, ends_at, place_label, geometry, created_by)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7,
               CASE WHEN $8::float8 IS NULL THEN NULL
                    ELSE ST_SetSRID(ST_MakePoint($8::float8, $9::float8), 4326) END, $10)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.body,
        input.category,
        input.startsAt,
        input.endsAt,
        input.placeLabel ?? null,
        input.geometry?.lon ?? null,
        input.geometry?.lat ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Event insert returned no row");
    return mapEvent(row);
  });
}

export async function updateEvent(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateEventRequest,
): Promise<EventItem> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: EventItem["status"];
      published_at: Date | null;
    }>(
      `SELECT version, status, published_at FROM events
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Event not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Event was modified by another request");
    }
    const publishedAt =
      input.status === "published"
        ? (current.published_at ?? new Date())
        : current.published_at;
    const result = await client.query<EventRow>(
      `UPDATE events
       SET status = $3, published_at = $4, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId, input.status, publishedAt],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Event was modified by another request");
    return mapEvent(row);
  });
}

/**
 * Public read path: no credential. The tenant is resolved from the host by
 * the caller; only published, not-yet-ended events are returned, so drafts
 * never leak and expired events leave the agenda (and the map) at ends_at.
 */
export async function listPublicEvents(
  pool: Pool,
  tenantId: string,
): Promise<PublicEvent[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<EventRow>(
        `SELECT ${COLUMNS} FROM events
         WHERE tenant_id = $1
           AND status = 'published'
           AND ends_at > now()
         ORDER BY starts_at ASC, id ASC
         LIMIT 100`,
        [tenantId],
      );
      return result.rows.map((row) => ({
        id: row.id,
        title: row.title,
        body: row.body,
        category: row.category,
        startsAt: row.starts_at.toISOString(),
        endsAt: row.ends_at.toISOString(),
        placeLabel: row.place_label,
        geometry: geometry(row),
      }));
    },
  );
}
