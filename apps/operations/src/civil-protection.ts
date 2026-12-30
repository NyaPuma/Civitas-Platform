import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateEmergencyPlanRequest,
  CreateOperationLogEntryRequest,
  CreateRoadClosureRequest,
  CreateShiftRequest,
  CreateVolunteerRequest,
  CreateWorkOrderRequest,
  EmergencyPlan,
  Incident,
  IncidentAar,
  OperationLogEntry,
  PlanChecklistItem,
  PublicRoadClosure,
  RoadClosure,
  Shift,
  UpdateEmergencyPlanRequest,
  UpdateVolunteerRequest,
  UpdateWorkOrderRequest,
  UpsertIncidentReportRequest,
  Volunteer,
  WorkOrder,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
function publicScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

// ─── Operation log ───────────────────────────────────────────────────────────

const LOG_COLUMNS = `id, incident_id, kind, body, mentions, created_by, created_at`;

interface LogRow {
  id: string;
  incident_id: string | null;
  kind: OperationLogEntry["kind"];
  body: string;
  mentions: unknown;
  created_by: string;
  created_at: Date;
}

function mapLog(row: LogRow): OperationLogEntry {
  return {
    id: row.id,
    incidentId: row.incident_id,
    kind: row.kind,
    body: row.body,
    mentions: Array.isArray(row.mentions)
      ? row.mentions.filter((m): m is string => typeof m === "string")
      : [],
    actorUserId: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createOperationLogEntry(
  pool: Pool,
  context: TenantContext,
  input: CreateOperationLogEntryRequest,
): Promise<OperationLogEntry> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<LogRow>(
      `INSERT INTO operation_log_entries (tenant_id, incident_id, kind, body, mentions, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING ${LOG_COLUMNS}`,
      [
        context.tenantId,
        input.incidentId ?? null,
        input.kind,
        input.body,
        JSON.stringify(input.mentions),
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Log insert returned no row");
    return mapLog(row);
  });
}

export async function listOperationLog(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
  incidentId?: string,
): Promise<PaginatedResult<OperationLogEntry>> {
  const incident = incidentId ?? null;
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM operation_log_entries
                 WHERE tenant_id = $1 AND ($2::uuid IS NULL OR incident_id = $2)`,
      countParams: [context.tenantId, incident],
      dataSql: `SELECT ${LOG_COLUMNS} FROM operation_log_entries
                WHERE tenant_id = $1 AND ($2::uuid IS NULL OR incident_id = $2)
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId, incident],
      params,
      mapRow: mapLog,
    }),
  );
}

/** CSV export of the full log (newest first), RFC 4180 quoting. */
export function operationLogToCsv(entries: OperationLogEntry[]): string {
  const esc = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = ["created_at,kind,incident_id,actor_user_id,mentions,body"];
  for (const entry of entries) {
    lines.push(
      [
        entry.createdAt,
        entry.kind,
        entry.incidentId ?? "",
        entry.actorUserId,
        entry.mentions.join(";"),
        entry.body,
      ]
        .map(esc)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

export async function listOperationLogForExport(
  pool: Pool,
  context: TenantContext,
): Promise<OperationLogEntry[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<LogRow>(
      `SELECT ${LOG_COLUMNS} FROM operation_log_entries
       WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1000`,
      [context.tenantId],
    );
    return result.rows.map(mapLog);
  });
}

// ─── Emergency plans ─────────────────────────────────────────────────────────

const PLAN_COLUMNS = `id, code, title, kind, activation_level, body, version, created_at, updated_at`;

interface PlanRow {
  id: string;
  code: string;
  title: string;
  kind: EmergencyPlan["kind"];
  activation_level: EmergencyPlan["activationLevel"];
  body: string;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface ChecklistRow {
  id: string;
  plan_id: string;
  role_title: string;
  task: string;
  sort_order: number;
  done: boolean;
  done_by: string | null;
  done_at: Date | null;
}

function mapChecklist(row: ChecklistRow): PlanChecklistItem {
  return {
    id: row.id,
    planId: row.plan_id,
    roleTitle: row.role_title,
    task: row.task,
    sortOrder: row.sort_order,
    done: row.done,
    doneBy: row.done_by,
    doneAt: row.done_at?.toISOString() ?? null,
  };
}

const CHECKLIST_COLUMNS = `id, plan_id, role_title, task, sort_order, done, done_by, done_at`;

async function loadChecklist(
  client: Parameters<Parameters<typeof withTenantTransaction>[2]>[0],
  tenantId: string,
  planId: string,
): Promise<PlanChecklistItem[]> {
  const result = await client.query<ChecklistRow>(
    `SELECT ${CHECKLIST_COLUMNS} FROM plan_checklist_items
     WHERE tenant_id = $1 AND plan_id = $2 ORDER BY sort_order, id`,
    [tenantId, planId],
  );
  return result.rows.map(mapChecklist);
}

function mapPlan(row: PlanRow, checklist: PlanChecklistItem[]): EmergencyPlan {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    kind: row.kind,
    activationLevel: row.activation_level,
    body: row.body,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    checklist,
  };
}

export async function createEmergencyPlan(
  pool: Pool,
  context: TenantContext,
  input: CreateEmergencyPlanRequest,
): Promise<EmergencyPlan> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<PlanRow>(
        `INSERT INTO emergency_plans (tenant_id, code, title, kind, body, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${PLAN_COLUMNS}`,
        [context.tenantId, input.code, input.title, input.kind, input.body, context.userId],
      );
      const row = result.rows[0];
      if (!row) throw new ConflictError("Plan code already exists for this municipality");
      return mapPlan(row, []);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new ConflictError("Plan code already exists for this municipality");
      }
      throw error;
    }
  });
}

export async function listEmergencyPlans(
  pool: Pool,
  context: TenantContext,
): Promise<EmergencyPlan[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<PlanRow>(
      `SELECT ${PLAN_COLUMNS} FROM emergency_plans
       WHERE tenant_id = $1 ORDER BY code, id`,
      [context.tenantId],
    );
    const plans: EmergencyPlan[] = [];
    for (const row of result.rows) {
      plans.push(mapPlan(row, await loadChecklist(client, context.tenantId, row.id)));
    }
    return plans;
  });
}

export async function getEmergencyPlan(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<EmergencyPlan> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<PlanRow>(
      `SELECT ${PLAN_COLUMNS} FROM emergency_plans WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Emergency plan not found");
    return mapPlan(row, await loadChecklist(client, context.tenantId, row.id));
  });
}

export async function updateEmergencyPlan(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateEmergencyPlanRequest,
): Promise<EmergencyPlan> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const existing = await client.query<PlanRow>(
      `SELECT ${PLAN_COLUMNS} FROM emergency_plans
       WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Emergency plan not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Plan was modified by another request");
    }
    const result = await client.query<PlanRow>(
      `UPDATE emergency_plans
       SET activation_level = $3, title = $4, body = $5,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 RETURNING ${PLAN_COLUMNS}`,
      [
        id,
        context.tenantId,
        input.activationLevel ?? current.activation_level,
        input.title ?? current.title,
        input.body ?? current.body,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Plan was modified by another request");
    return mapPlan(row, await loadChecklist(client, context.tenantId, row.id));
  });
}

export async function addPlanChecklistItem(
  pool: Pool,
  context: TenantContext,
  planId: string,
  input: { roleTitle: string; task: string; sortOrder: number },
): Promise<PlanChecklistItem> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const plan = await client.query(
      "SELECT 1 FROM emergency_plans WHERE id = $1 AND tenant_id = $2",
      [planId, context.tenantId],
    );
    if (!plan.rows[0]) throw new NotFoundError("Emergency plan not found");
    const result = await client.query<ChecklistRow>(
      `INSERT INTO plan_checklist_items (tenant_id, plan_id, role_title, task, sort_order)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${CHECKLIST_COLUMNS}`,
      [context.tenantId, planId, input.roleTitle, input.task, input.sortOrder],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Checklist insert returned no row");
    return mapChecklist(row);
  });
}

export async function setPlanChecklistItemDone(
  pool: Pool,
  context: TenantContext,
  planId: string,
  itemId: string,
  done: boolean,
): Promise<PlanChecklistItem> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ChecklistRow>(
      `UPDATE plan_checklist_items
       SET done = $4, done_by = CASE WHEN $4 THEN $5::uuid ELSE NULL END,
           done_at = CASE WHEN $4 THEN now() ELSE NULL END
       WHERE id = $1 AND plan_id = $2 AND tenant_id = $3
       RETURNING ${CHECKLIST_COLUMNS}`,
      [itemId, planId, context.tenantId, done, context.userId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Checklist item not found");
    return mapChecklist(row);
  });
}

// ─── Shifts ──────────────────────────────────────────────────────────────────

const SHIFT_COLUMNS = `id, team_resource_id, display_name, role_title, starts_at, ends_at, readiness, created_at`;

interface ShiftRow {
  id: string;
  team_resource_id: string | null;
  display_name: string;
  role_title: string;
  starts_at: Date;
  ends_at: Date;
  readiness: Shift["readiness"];
  created_at: Date;
}

function mapShift(row: ShiftRow): Shift {
  return {
    id: row.id,
    teamResourceId: row.team_resource_id,
    displayName: row.display_name,
    roleTitle: row.role_title,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    readiness: row.readiness,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createShift(
  pool: Pool,
  context: TenantContext,
  input: CreateShiftRequest,
): Promise<Shift> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ShiftRow>(
      `INSERT INTO shifts (tenant_id, team_resource_id, display_name, role_title, starts_at, ends_at, readiness, created_by)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8)
       RETURNING ${SHIFT_COLUMNS}`,
      [
        context.tenantId,
        input.teamResourceId ?? null,
        input.displayName,
        input.roleTitle,
        input.startsAt,
        input.endsAt,
        input.readiness,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Shift insert returned no row");
    return mapShift(row);
  });
}

export async function listShifts(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Shift>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM shifts WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${SHIFT_COLUMNS} FROM shifts
                WHERE tenant_id = $1
                ORDER BY starts_at ASC, id ASC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapShift,
    }),
  );
}

// ─── Volunteers ──────────────────────────────────────────────────────────────

const VOLUNTEER_COLUMNS = `id, display_name, contact, certifications, status, availability_note, version, created_at, updated_at`;

interface VolunteerRow {
  id: string;
  display_name: string;
  contact: string;
  certifications: unknown;
  status: Volunteer["status"];
  availability_note: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapVolunteer(row: VolunteerRow): Volunteer {
  return {
    id: row.id,
    displayName: row.display_name,
    contact: row.contact,
    certifications: Array.isArray(row.certifications)
      ? row.certifications.filter((c): c is string => typeof c === "string")
      : [],
    status: row.status,
    availabilityNote: row.availability_note,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createVolunteer(
  pool: Pool,
  context: TenantContext,
  input: CreateVolunteerRequest,
): Promise<Volunteer> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<VolunteerRow>(
      `INSERT INTO volunteers (tenant_id, display_name, contact, certifications, availability_note, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING ${VOLUNTEER_COLUMNS}`,
      [
        context.tenantId,
        input.displayName,
        input.contact,
        JSON.stringify(input.certifications),
        input.availabilityNote ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Volunteer insert returned no row");
    return mapVolunteer(row);
  });
}

export async function listVolunteers(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Volunteer>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM volunteers WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${VOLUNTEER_COLUMNS} FROM volunteers
                WHERE tenant_id = $1 ORDER BY display_name, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapVolunteer,
    }),
  );
}

export async function updateVolunteer(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateVolunteerRequest,
): Promise<Volunteer> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<VolunteerRow>(
      `UPDATE volunteers SET status = $3, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND version = $4
       RETURNING ${VOLUNTEER_COLUMNS}`,
      [id, context.tenantId, input.status, input.expectedVersion],
    );
    const row = result.rows[0];
    if (!row) {
      const exists = await client.query("SELECT 1 FROM volunteers WHERE id = $1 AND tenant_id = $2", [id, context.tenantId]);
      if (!exists.rows[0]) throw new NotFoundError("Volunteer not found");
      throw new ConflictError("Volunteer was modified by another request");
    }
    return mapVolunteer(row);
  });
}

// ─── Road closures ───────────────────────────────────────────────────────────

const CLOSURE_COLUMNS = `id, title, street_label, reason, detour_text, starts_at, ends_at,
                          ST_X(geometry) AS geometry_lon, ST_Y(geometry) AS geometry_lat,
                          version, created_at, updated_at`;

interface ClosureRow {
  id: string;
  title: string;
  street_label: string;
  reason: RoadClosure["reason"];
  detour_text: string | null;
  starts_at: Date;
  ends_at: Date;
  geometry_lon: number | null;
  geometry_lat: number | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapClosure(row: ClosureRow): RoadClosure {
  return {
    id: row.id,
    title: row.title,
    streetLabel: row.street_label,
    reason: row.reason,
    detourText: row.detour_text,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    geometry:
      row.geometry_lon !== null && row.geometry_lat !== null
        ? { lon: row.geometry_lon, lat: row.geometry_lat }
        : null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createRoadClosure(
  pool: Pool,
  context: TenantContext,
  input: CreateRoadClosureRequest,
): Promise<RoadClosure> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ClosureRow>(
      `INSERT INTO road_closures
         (tenant_id, title, street_label, reason, detour_text, starts_at, ends_at, geometry, created_by)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz,
               CASE WHEN $8::float8 IS NULL THEN NULL
                    ELSE ST_SetSRID(ST_MakePoint($8::float8, $9::float8), 4326) END, $10)
       RETURNING ${CLOSURE_COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.streetLabel,
        input.reason,
        input.detourText ?? null,
        input.startsAt,
        input.endsAt,
        input.geometry?.lon ?? null,
        input.geometry?.lat ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Road closure insert returned no row");
    return mapClosure(row);
  });
}

export async function listRoadClosures(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<RoadClosure>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM road_closures WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${CLOSURE_COLUMNS} FROM road_closures
                WHERE tenant_id = $1 ORDER BY starts_at ASC, id ASC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapClosure,
    }),
  );
}

/** Public: closures whose window includes now (or starts within 7 days). */
export async function listPublicRoadClosures(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicRoadClosure>> {
  return withTenantTransaction(pool, publicScope(tenantId), (client) =>
    paginatedQuery<ClosureRow, PublicRoadClosure>(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM road_closures
                 WHERE tenant_id = $1 AND ends_at > now()
                   AND starts_at <= now() + interval '7 days'`,
      countParams: [tenantId],
      dataSql: `SELECT ${CLOSURE_COLUMNS} FROM road_closures
                WHERE tenant_id = $1 AND ends_at > now()
                  AND starts_at <= now() + interval '7 days'
                ORDER BY starts_at ASC, id ASC`,
      dataParams: [tenantId],
      params,
      mapRow: (row) => {
        const closure = mapClosure(row);
        return {
          id: closure.id,
          title: closure.title,
          streetLabel: closure.streetLabel,
          reason: closure.reason,
          detourText: closure.detourText,
          startsAt: closure.startsAt,
          endsAt: closure.endsAt,
          geometry: closure.geometry,
        };
      },
    }),
  );
}

// ─── Work orders ─────────────────────────────────────────────────────────────

const WO_COLUMNS = `id, title, description, incident_id, team_label, status, priority,
                     scheduled_on, cost_cents, version, created_at, updated_at`;

interface WorkOrderRow {
  id: string;
  title: string;
  description: string;
  incident_id: string | null;
  team_label: string | null;
  status: WorkOrder["status"];
  priority: WorkOrder["priority"];
  scheduled_on: string | null;
  cost_cents: number;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapWorkOrder(row: WorkOrderRow): WorkOrder {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    incidentId: row.incident_id,
    teamLabel: row.team_label,
    status: row.status,
    priority: row.priority,
    scheduledOn: row.scheduled_on,
    costCents: row.cost_cents,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createWorkOrder(
  pool: Pool,
  context: TenantContext,
  input: CreateWorkOrderRequest,
): Promise<WorkOrder> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    if (input.incidentId) {
      const incident = await client.query(
        "SELECT 1 FROM incidents WHERE id = $1 AND tenant_id = $2",
        [input.incidentId, context.tenantId],
      );
      if (!incident.rows[0]) throw new NotFoundError("Incident not found");
    }
    const result = await client.query<WorkOrderRow>(
      `INSERT INTO work_orders
         (tenant_id, title, description, incident_id, team_label, priority, scheduled_on, cost_cents, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${WO_COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.description,
        input.incidentId ?? null,
        input.teamLabel ?? null,
        input.priority,
        input.scheduledOn ?? null,
        input.costCents,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Work order insert returned no row");
    return mapWorkOrder(row);
  });
}

export async function listWorkOrders(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<WorkOrder>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM work_orders WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${WO_COLUMNS} FROM work_orders
                WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapWorkOrder,
    }),
  );
}

export async function updateWorkOrder(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateWorkOrderRequest,
): Promise<WorkOrder> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const existing = await client.query<WorkOrderRow>(
      `SELECT ${WO_COLUMNS} FROM work_orders WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Work order not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Work order was modified by another request");
    }
    const result = await client.query<WorkOrderRow>(
      `UPDATE work_orders
       SET status = $3,
           team_label = CASE WHEN $4::boolean THEN $5 ELSE team_label END,
           scheduled_on = CASE WHEN $6::boolean THEN $7::date ELSE scheduled_on END,
           cost_cents = coalesce($8, cost_cents),
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 RETURNING ${WO_COLUMNS}`,
      [
        id,
        context.tenantId,
        input.status ?? current.status,
        input.teamLabel !== undefined,
        input.teamLabel ?? null,
        input.scheduledOn !== undefined,
        input.scheduledOn ?? null,
        input.costCents ?? null,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Work order was modified by another request");
    return mapWorkOrder(row);
  });
}

// ─── After-action report ─────────────────────────────────────────────────────

interface HistoryRow {
  action: string;
  from_status: Incident["status"] | null;
  to_status: Incident["status"] | null;
  occurred_at: Date;
}

export async function getIncidentAar(
  pool: Pool,
  context: TenantContext,
  incidentId: string,
): Promise<IncidentAar> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const incident = await client.query<{ status: Incident["status"]; created_at: Date }>(
      "SELECT status, created_at FROM incidents WHERE id = $1 AND tenant_id = $2",
      [incidentId, context.tenantId],
    );
    const row = incident.rows[0];
    if (!row) throw new NotFoundError("Incident not found");
    const history = await client.query<HistoryRow>(
      `SELECT action, from_status, to_status, occurred_at
       FROM incident_history
       WHERE tenant_id = $1 AND incident_id = $2
       ORDER BY occurred_at ASC, id ASC`,
      [context.tenantId, incidentId],
    );
    const firstActive = history.rows.find(
      (entry) => entry.action === "status_changed" && entry.to_status === "active",
    );
    const resolved = history.rows.find(
      (entry) => entry.action === "status_changed" && entry.to_status === "resolved",
    );
    const report = await client.query<{
      incident_id: string;
      lessons_learned: string;
      recommendations: string;
      version: number;
      created_at: Date;
      updated_at: Date;
    }>(
      "SELECT incident_id, lessons_learned, recommendations, version, created_at, updated_at FROM incident_reports WHERE tenant_id = $1 AND incident_id = $2",
      [context.tenantId, incidentId],
    );
    const reportRow = report.rows[0];
    const secondsBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 1000));
    return {
      incidentId,
      status: row.status,
      createdAt: row.created_at.toISOString(),
      firstActiveAt: firstActive?.occurred_at.toISOString() ?? null,
      resolvedAt: resolved?.occurred_at.toISOString() ?? null,
      timeToActiveSeconds: firstActive
        ? secondsBetween(row.created_at, firstActive.occurred_at)
        : null,
      timeToResolveSeconds: resolved
        ? secondsBetween(row.created_at, resolved.occurred_at)
        : null,
      timeline: history.rows.map((entry) => ({
        action: entry.action,
        fromStatus: entry.from_status,
        toStatus: entry.to_status,
        occurredAt: entry.occurred_at.toISOString(),
      })),
      report: reportRow
        ? {
            incidentId: reportRow.incident_id,
            lessonsLearned: reportRow.lessons_learned,
            recommendations: reportRow.recommendations,
            version: reportRow.version,
            createdAt: reportRow.created_at.toISOString(),
            updatedAt: reportRow.updated_at.toISOString(),
          }
        : null,
    };
  });
}

export async function upsertIncidentReport(
  pool: Pool,
  context: TenantContext,
  incidentId: string,
  input: UpsertIncidentReportRequest,
): Promise<IncidentAar> {
  await withTenantTransaction(pool, scope(context), async (client) => {
    const incident = await client.query(
      "SELECT 1 FROM incidents WHERE id = $1 AND tenant_id = $2",
      [incidentId, context.tenantId],
    );
    if (!incident.rows[0]) throw new NotFoundError("Incident not found");
    await client.query(
      `INSERT INTO incident_reports (tenant_id, incident_id, lessons_learned, recommendations, created_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (incident_id) DO UPDATE
         SET lessons_learned = EXCLUDED.lessons_learned,
             recommendations = EXCLUDED.recommendations,
             version = incident_reports.version + 1, updated_at = now()`,
      [
        context.tenantId,
        incidentId,
        input.lessonsLearned,
        input.recommendations,
        context.userId,
      ],
    );
  });
  return getIncidentAar(pool, context, incidentId);
}
