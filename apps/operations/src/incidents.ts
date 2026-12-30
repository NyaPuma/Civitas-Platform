import { randomBytes } from "node:crypto";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  AssignResourceRequest,
  CreateIncidentRequest,
  IncidentHistoryEntry,
  IncidentResourceAssignment,
  Incident,
  ListIncidentsQuery,
  ListIncidentsResponse,
  PublicIncidentPin,
  PublicIncidentTracking,
  PublicReportRequest,
  PublicReportResponse,
  UpdateIncidentRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";
import { buildIncidentEvent } from "./events.ts";
import { decodeCursor, encodeCursor } from "@civitas/service-kit";

export interface RequestContext extends TenantContext {
  correlationId: string;
}

/**
 * Tracking code format (pinned): 4 groups of 4 Crockford base32 symbols
 * (the alphabet excludes I, L, O and U), hyphen-separated. Each symbol is
 * the low 5 bits of a fresh `crypto.randomBytes` byte, so the 16 symbols
 * carry 80 bits of entropy; lookup normalization is case-insensitive and
 * separator-insensitive (see `normalizeTrackingCode`).
 */
const TRACKING_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function generateTrackingCode(): string {
  const symbols = Array.from(randomBytes(16), (byte) =>
    TRACKING_CODE_ALPHABET.charAt(byte & 31),
  ).join("");
  return [0, 1, 2, 3]
    .map((group) => symbols.slice(group * 4, group * 4 + 4))
    .join("-");
}

/** Trim, uppercase and strip separators (hyphens, whitespace, underscores). */
export function normalizeTrackingCode(input: string): string {
  return input.trim().toUpperCase().replace(/[\s_-]+/g, "");
}

const NORMALIZED_TRACKING_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{16}$/;

/** Convert a normalized citizen input back to the stored grouped format. */
export function canonicalTrackingCodeFor(input: string): string | null {
  const normalized = normalizeTrackingCode(input);
  if (!NORMALIZED_TRACKING_CODE_PATTERN.test(normalized)) return null;
  return normalized.match(/.{4}/g)!.join("-");
}

interface IncidentRow {
  id: string;
  title: string;
  description: string | null;
  type: Incident["type"];
  severity: Incident["severity"];
  status: Incident["status"];
  location: string | null;
  geometry_lon: number | null;
  geometry_lat: number | null;
  source: Incident["source"];
  report_category: Incident["reportCategory"];
  tracking_code: string | null;
  also_seen_count: number;
  sla_due_at: Date | null;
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
    geometry:
      row.geometry_lon !== null && row.geometry_lat !== null
        ? { lon: row.geometry_lon, lat: row.geometry_lat }
        : null,
    source: row.source,
    reportCategory: row.report_category,
    trackingCode: row.tracking_code ?? null,
    alsoSeenCount: row.also_seen_count ?? 0,
    slaDueAt: row.sla_due_at?.toISOString() ?? null,
    version: row.version,
    occurredAt: row.occurred_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const COLUMNS = `id, title, description, type, severity, status, location,
                 ST_X(geometry) AS geometry_lon, ST_Y(geometry) AS geometry_lat,
                 source, report_category, tracking_code, also_seen_count,
                 sla_due_at,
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
      const filterValues: unknown[] = [
        context.tenantId,
        query.status ?? null,
        query.type ?? null,
        query.severity ?? null,
        query.q ? `%${query.q}%` : null,
      ];
      const filterClause = `tenant_id = $1
        AND ($2::text IS NULL OR status = $2)
        AND ($3::text IS NULL OR type = $3)
        AND ($4::text IS NULL OR severity = $4)
        AND ($5::text IS NULL OR title ILIKE $5 OR description ILIKE $5)`;
      if (query.updatedSince) {
        const result = await client.query<IncidentRow>(
          `SELECT ${COLUMNS} FROM incidents
           WHERE ${filterClause} AND updated_at > $6::timestamptz
           ORDER BY updated_at ASC, id ASC
           LIMIT $7`,
          [...filterValues, query.updatedSince, query.limit],
        );
        return { items: result.rows.map(mapIncident), nextCursor: null };
      }
      const values: unknown[] = [...filterValues];
      let where = filterClause;
      if (query.cursor) {
        const cursor = decodeCursor(query.cursor);
        values.push(cursor.createdAt, cursor.id);
        where += ` AND (created_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`;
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
           (tenant_id, title, description, type, severity, location, geometry, created_by)
         VALUES ($1, $2, $3, $4, $5, $6,
                 ST_SetSRID(ST_MakePoint($8::float8, $9::float8), 4326), $7)
         RETURNING ${COLUMNS}`,
        [
          context.tenantId,
          input.title,
          input.description ?? null,
          input.type,
          input.severity,
          input.location ?? null,
          context.userId,
          input.geometry?.lon ?? null,
          input.geometry?.lat ?? null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Incident insert returned no row");
      const incident = mapIncident(row);
      await client.query(
        `INSERT INTO incident_history
           (tenant_id, incident_id, action, to_status, actor_user_id)
         VALUES ($1, $2, 'created', $3, $4)`,
        [context.tenantId, incident.id, incident.status, context.userId],
      );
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
      const existing = await client.query<{
        version: number;
        status: Incident["status"];
        type: Incident["type"];
        severity: Incident["severity"];
        geometry_lon: number | null;
        geometry_lat: number | null;
      }>(
        `SELECT version, status, type, severity,
                ST_X(geometry) AS geometry_lon, ST_Y(geometry) AS geometry_lat
         FROM incidents WHERE id = $1 AND tenant_id = $2`,
        [id, context.tenantId],
      );
      const current = existing.rows[0];
      if (!current) throw new NotFoundError("Incident not found");
      if (current.version !== input.expectedVersion) {
        throw new ConflictError("Incident was modified by another request");
      }
      const status = input.status ?? current.status;
      const type = input.type ?? current.type;
      const severity = input.severity ?? current.severity;
      const geometry =
        input.geometry !== undefined
          ? input.geometry
          : current.geometry_lon !== null && current.geometry_lat !== null
            ? { lon: current.geometry_lon, lat: current.geometry_lat }
            : null;
      const changedFields: string[] = [];
      if (status !== current.status) changedFields.push("status");
      if (type !== current.type) changedFields.push("type");
      if (severity !== current.severity) changedFields.push("severity");
      if (
        (geometry?.lon ?? null) !== current.geometry_lon ||
        (geometry?.lat ?? null) !== current.geometry_lat
      ) {
        changedFields.push("geometry");
      }
      if (changedFields.length === 0) {
        throw new ConflictError("Incident is unchanged");
      }
      const result = await client.query<IncidentRow>(
        `UPDATE incidents
         SET status = $3, type = $4, severity = $5,
             geometry = ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326),
             version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND version = $8
         RETURNING ${COLUMNS}`,
        [
          id,
          context.tenantId,
          status,
          type,
          severity,
          geometry?.lon ?? null,
          geometry?.lat ?? null,
          input.expectedVersion,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new ConflictError("Incident was modified by another request");
      const incident = mapIncident(row);
      if (changedFields.includes("status")) {
        await client.query(
          `INSERT INTO incident_history
             (tenant_id, incident_id, action, from_status, to_status, actor_user_id)
           VALUES ($1, $2, 'status_changed', $3, $4, $5)`,
          [context.tenantId, incident.id, current.status, incident.status, context.userId],
        );
      }
      const event = buildIncidentEvent({
        eventType: "operations.incident.updated",
        tenantId: context.tenantId,
        actorId: context.userId,
        incident,
        correlationId: context.correlationId,
        changedFields,
      });
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, event.eventType, event],
      );
      return incident;
    },
  );
}

/**
 * Public pin projection: located incidents that are staff-created (public
 * immediately, including while reported) or staff-accepted citizen reports
 * (active). Resolved incidents are never public. The tenant is resolved by
 * the caller from the host; only the pin fields leave the service.
 */
export async function listPublicIncidentPins(
  pool: Pool,
  tenantId: string,
): Promise<PublicIncidentPin[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<{
        id: string;
        type: PublicIncidentPin["type"];
        severity: PublicIncidentPin["severity"];
        status: PublicIncidentPin["status"];
        geometry_lon: number;
        geometry_lat: number;
        updated_at: Date;
      }>(
        `SELECT id, type, severity, status,
                ST_X(geometry) AS geometry_lon, ST_Y(geometry) AS geometry_lat,
                updated_at
         FROM incidents
         WHERE tenant_id = $1
           AND geometry IS NOT NULL
           AND status <> 'resolved'
           AND (source = 'staff' OR status = 'active')
         ORDER BY updated_at DESC, id ASC
         LIMIT 500`,
        [tenantId],
      );
      return result.rows.map((row) => ({
        reference: row.id,
        type: row.type,
        severity: row.severity,
        status: row.status,
        geometry: { lon: row.geometry_lon, lat: row.geometry_lat },
        updatedAt: row.updated_at.toISOString(),
      }));
    },
  );
}

/**
 * Anonymous citizen report: stored as a staff-only incident until staff accept
 * it (status `active`). No personal data is stored - the optional free text is
 * the incident description, visible to staff only. The system actor is the
 * same sentinel used by public reads, so RLS authorization never depends on a
 * citizen identity that does not exist.
 */
export async function createPublicReport(
  pool: Pool,
  tenantId: string,
  input: PublicReportRequest,
  correlationId: string,
  options: { slaHours?: number } = {},
): Promise<PublicReportResponse> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      // Only public-origin, recent, nearby reports with an existing citizen
      // code can absorb a duplicate. Geography makes the 100 unit threshold
      // metres rather than degrees on the WGS84 geometry column.
      const duplicate = await client.query<IncidentRow>(
        `SELECT ${COLUMNS}
         FROM incidents
         WHERE tenant_id = $1
           AND source = 'public_report'
           AND tracking_code IS NOT NULL
           AND report_category = $2
           AND status <> 'resolved'
           AND created_at >= now() - interval '30 days'
           AND ST_DWithin(
             geometry::geography,
             ST_SetSRID(ST_MakePoint($3::float8, $4::float8), 4326)::geography,
             100
           )
         ORDER BY geometry::geography <->
           ST_SetSRID(ST_MakePoint($3::float8, $4::float8), 4326)::geography
         LIMIT 1`,
        [tenantId, input.category, input.geometry.lon, input.geometry.lat],
      );
      const duplicateRow = duplicate.rows[0];
      if (duplicateRow) {
        // The merged free text is deliberately discarded. Keep the aggregate
        // version unchanged: this is a counter update, not a staff edit.
        const updated = await client.query<IncidentRow>(
          `UPDATE incidents
           SET also_seen_count = also_seen_count + 1, updated_at = now()
           WHERE id = $1 AND tenant_id = $2
           RETURNING ${COLUMNS}`,
          [duplicateRow.id, tenantId],
        );
        const updatedRow = updated.rows[0];
        if (!updatedRow) {
          throw new Error("Duplicate incident update returned no row");
        }
        const incident = mapIncident(updatedRow);
        if (!incident.trackingCode) {
          throw new Error("Duplicate incident has no tracking code");
        }
        const event = buildIncidentEvent({
          eventType: "operations.incident.updated",
          tenantId,
          actorId: SYSTEM_ACTOR_ID,
          incident,
          correlationId,
          changedFields: ["alsoSeen"],
        });
        await client.query(
          "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
          [tenantId, event.eventType, event],
        );
        return {
          reference: incident.id,
          trackingCode: incident.trackingCode,
          merged: true,
        };
      }

      const trackingCode = generateTrackingCode();
      const slaHours = options.slaHours ?? 72;
      const result = await client.query<IncidentRow>(
        `INSERT INTO incidents
           (tenant_id, title, description, type, severity, geometry,
            source, report_category, created_by, tracking_code, sla_due_at)
         VALUES ($1, $2, $3, 'other', 'low',
                 ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326),
                 'public_report', $6, $7, $8,
                 now() + ($9::float8 * interval '1 hour'))
         RETURNING ${COLUMNS}`,
        [
          tenantId,
          `Public report: ${input.category}`,
          input.text ?? null,
          input.geometry.lon,
          input.geometry.lat,
          input.category,
          SYSTEM_ACTOR_ID,
          trackingCode,
          slaHours,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Public report insert returned no row");
      const incident = mapIncident(row);
      await client.query(
        `INSERT INTO incident_history
           (tenant_id, incident_id, action, to_status, actor_user_id)
         VALUES ($1, $2, 'created', $3, $4)`,
        [tenantId, incident.id, incident.status, SYSTEM_ACTOR_ID],
      );
      // Staff triage sees the pending report in the operational feed without
      // a reload; the public map hint is harmless because the projection
      // hides unaccepted reports.
      const event = buildIncidentEvent({
        eventType: "operations.incident.created",
        tenantId,
        actorId: SYSTEM_ACTOR_ID,
        incident,
        correlationId,
      });
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [tenantId, event.eventType, event],
      );
      return { reference: incident.id, trackingCode, merged: false };
    },
  );
}

/**
 * Return only the possession-proof tracking projection. The incident row and
 * its history stay inside the tenant transaction; no geometry, free text or
 * actor identity is included in the returned value.
 */
export async function getPublicTracking(
  pool: Pool,
  tenantId: string,
  code: string,
): Promise<PublicIncidentTracking> {
  const canonicalCode = canonicalTrackingCodeFor(code);
  if (!canonicalCode) throw new NotFoundError("Incident not found");

  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<IncidentRow>(
        `SELECT ${COLUMNS}
         FROM incidents
         WHERE tenant_id = $1
           AND tracking_code = $2
           AND source = 'public_report'`,
        [tenantId, canonicalCode],
      );
      const row = result.rows[0];
      if (!row || !row.report_category) {
        throw new NotFoundError("Incident not found");
      }
      const incident = mapIncident(row);
      const historyResult = await client.query<{
        action: IncidentHistoryEntry["action"];
        to_status: IncidentHistoryEntry["toStatus"];
        occurred_at: Date;
      }>(
        `SELECT action, to_status, occurred_at
         FROM incident_history
         WHERE tenant_id = $1 AND incident_id = $2
         ORDER BY occurred_at ASC, id ASC`,
        [tenantId, incident.id],
      );
      const created = historyResult.rows.find(
        (entry) => entry.action === "created",
      );
      if (!created) throw new NotFoundError("Incident not found");
      const accepted = historyResult.rows.find(
        (entry) =>
          entry.action === "status_changed" && entry.to_status === "active",
      );
      const resolved = historyResult.rows.find(
        (entry) =>
          entry.action === "status_changed" && entry.to_status === "resolved",
      );
      const submittedAt = created.occurred_at.toISOString();
      const acceptedAt = accepted?.occurred_at.toISOString() ?? null;
      const resolvedAt = resolved?.occurred_at.toISOString() ?? null;
      const timeline: PublicIncidentTracking["timeline"] = [
        { status: "submitted", at: submittedAt },
        ...(acceptedAt ? [{ status: "accepted" as const, at: acceptedAt }] : []),
        ...(resolvedAt
          ? [{ status: "resolved" as const, at: resolvedAt }]
          : []),
      ];
      return {
        category: row.report_category,
        status: incident.status,
        submittedAt,
        acceptedAt,
        resolvedAt,
        alsoSeenCount: incident.alsoSeenCount,
        slaDueAt: incident.slaDueAt,
        timeline,
      };
    },
  );
}

export async function getIncidentHistory(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<IncidentHistoryEntry[]> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const incident = await client.query(
        "SELECT id FROM incidents WHERE id = $1 AND tenant_id = $2",
        [id, context.tenantId],
      );
      if (!incident.rows[0]) throw new NotFoundError("Incident not found");
      const result = await client.query<{
        id: string;
        incident_id: string;
        action: IncidentHistoryEntry["action"];
        from_status: IncidentHistoryEntry["fromStatus"];
        to_status: IncidentHistoryEntry["toStatus"];
        actor_user_id: string;
        occurred_at: Date;
      }>(
        `SELECT id, incident_id, action, from_status, to_status,
                actor_user_id, occurred_at
         FROM incident_history
         WHERE tenant_id = $1 AND incident_id = $2
         ORDER BY occurred_at ASC, id ASC`,
        [context.tenantId, id],
      );
      return result.rows.map((row) => ({
        id: row.id,
        incidentId: row.incident_id,
        action: row.action,
        fromStatus: row.from_status,
        toStatus: row.to_status,
        actorUserId: row.actor_user_id,
        occurredAt: row.occurred_at.toISOString(),
      }));
    },
  );
}

interface AssignmentRow {
  id: string;
  resource_id: string;
  resource_name: string;
  resource_kind: string;
  resource_status: string;
  assigned_at: Date;
}

function mapAssignment(row: AssignmentRow): IncidentResourceAssignment {
  return {
    id: row.id,
    resourceId: row.resource_id,
    resourceName: row.resource_name,
    resourceKind: row.resource_kind,
    resourceStatus: row.resource_status,
    assignedAt: row.assigned_at.toISOString(),
  };
}

const ASSIGNMENT_SELECT = `SELECT ir.id, ir.resource_id, r.name AS resource_name,
                                  r.kind AS resource_kind, r.status AS resource_status,
                                  ir.assigned_at
                           FROM incident_resources ir
                           JOIN resources r
                             ON r.id = ir.resource_id AND r.tenant_id = ir.tenant_id`;

export async function listAssignments(
  pool: Pool,
  context: TenantContext,
  incidentId: string,
): Promise<IncidentResourceAssignment[]> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const incident = await client.query(
        "SELECT id FROM incidents WHERE id = $1 AND tenant_id = $2",
        [incidentId, context.tenantId],
      );
      if (!incident.rows[0]) throw new NotFoundError("Incident not found");
      const result = await client.query<AssignmentRow>(
        `${ASSIGNMENT_SELECT}
         WHERE ir.tenant_id = $1 AND ir.incident_id = $2
         ORDER BY ir.assigned_at ASC, ir.id ASC`,
        [context.tenantId, incidentId],
      );
      return result.rows.map(mapAssignment);
    },
  );
}

export interface AssignmentResult {
  incident: Incident;
  assignment: IncidentResourceAssignment;
}

export async function assignResource(
  pool: Pool,
  context: RequestContext,
  incidentId: string,
  input: AssignResourceRequest,
): Promise<AssignmentResult> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const locked = await client.query<{ version: number }>(
        "SELECT version FROM incidents WHERE id = $1 AND tenant_id = $2 FOR UPDATE",
        [incidentId, context.tenantId],
      );
      const current = locked.rows[0];
      if (!current) throw new NotFoundError("Incident not found");
      if (current.version !== input.expectedIncidentVersion) {
        throw new ConflictError("Incident was modified by another request");
      }
      const resource = await client.query<{
        id: string;
        name: string;
        kind: string;
        status: string;
      }>(
        "SELECT id, name, kind, status FROM resources WHERE id = $1 AND tenant_id = $2",
        [input.resourceId, context.tenantId],
      );
      const found = resource.rows[0];
      if (!found) throw new NotFoundError("Resource not found");
      if (found.status === "out_of_service") {
        throw new ConflictError("Resource is out of service");
      }
      const inserted = await client.query<{ id: string; assigned_at: Date }>(
        `INSERT INTO incident_resources
           (tenant_id, incident_id, resource_id, assigned_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, incident_id, resource_id) DO NOTHING
         RETURNING id, assigned_at`,
        [context.tenantId, incidentId, input.resourceId, context.userId],
      );
      const assignment = inserted.rows[0];
      if (!assignment) {
        throw new ConflictError("Resource is already assigned to this incident");
      }
      await client.query(
        `UPDATE resources
         SET status = 'assigned', version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND status = 'available'`,
        [input.resourceId, context.tenantId],
      );
      const updated = await client.query<IncidentRow>(
        `UPDATE incidents
         SET version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2
         RETURNING ${COLUMNS}`,
        [incidentId, context.tenantId],
      );
      const incident = mapIncident(updated.rows[0]!);
      await client.query(
        `INSERT INTO incident_history
           (tenant_id, incident_id, action, from_status, to_status,
            actor_user_id, details)
         VALUES ($1, $2, 'resource_assigned', $3, $3, $4, $5)`,
        [
          context.tenantId,
          incidentId,
          incident.status,
          context.userId,
          { resourceId: found.id, resourceName: found.name },
        ],
      );
      const event = buildIncidentEvent({
        eventType: "operations.incident.resource_assigned",
        tenantId: context.tenantId,
        actorId: context.userId,
        incident,
        correlationId: context.correlationId,
        resourceId: found.id,
      });
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, event.eventType, event],
      );
      return {
        incident,
        assignment: {
          id: assignment.id,
          resourceId: found.id,
          resourceName: found.name,
          resourceKind: found.kind,
          resourceStatus: "assigned",
          assignedAt: assignment.assigned_at.toISOString(),
        },
      };
    },
  );
}

export async function removeResourceAssignment(
  pool: Pool,
  context: RequestContext,
  incidentId: string,
  resourceId: string,
  expectedIncidentVersion: number,
): Promise<Incident> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const locked = await client.query<{ version: number }>(
        "SELECT version FROM incidents WHERE id = $1 AND tenant_id = $2 FOR UPDATE",
        [incidentId, context.tenantId],
      );
      const current = locked.rows[0];
      if (!current) throw new NotFoundError("Incident not found");
      if (current.version !== expectedIncidentVersion) {
        throw new ConflictError("Incident was modified by another request");
      }
      const removed = await client.query<{ id: string }>(
        `DELETE FROM incident_resources
         WHERE tenant_id = $1 AND incident_id = $2 AND resource_id = $3
         RETURNING id`,
        [context.tenantId, incidentId, resourceId],
      );
      if (!removed.rows[0]) throw new NotFoundError("Assignment not found");
      await client.query(
        `UPDATE resources
         SET status = 'available', version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND status = 'assigned'`,
        [resourceId, context.tenantId],
      );
      const updated = await client.query<IncidentRow>(
        `UPDATE incidents
         SET version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2
         RETURNING ${COLUMNS}`,
        [incidentId, context.tenantId],
      );
      const incident = mapIncident(updated.rows[0]!);
      await client.query(
        `INSERT INTO incident_history
           (tenant_id, incident_id, action, from_status, to_status,
            actor_user_id, details)
         VALUES ($1, $2, 'resource_removed', $3, $3, $4, $5)`,
        [
          context.tenantId,
          incidentId,
          incident.status,
          context.userId,
          { resourceId },
        ],
      );
      const event = buildIncidentEvent({
        eventType: "operations.incident.resource_removed",
        tenantId: context.tenantId,
        actorId: context.userId,
        incident,
        correlationId: context.correlationId,
        resourceId,
      });
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, event.eventType, event],
      );
      return incident;
    },
  );
}
