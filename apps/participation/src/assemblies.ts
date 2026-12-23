import type { Pool, PoolClient } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import { randomUUID } from "node:crypto";
import type {
  AmendAssemblyMotionRequest,
  AssemblyAgendaItem,
  AssemblyAgendaItemDetail,
  AssemblyMeeting,
  AssemblyMeetingDetail,
  AssemblyMeetingStatus,
  AssemblyMotion,
  AssemblyMotionStatus,
  AssemblyMotionVersion,
  AssemblyVotingRecord,
  CreateAssemblyAgendaItemRequest,
  CreateAssemblyMeetingRequest,
  CreateAssemblyMotionRequest,
  CreateAssemblyVotingRecordRequest,
  PublicAssemblyAgendaItem,
  PublicAssemblyMeeting,
  TransitionAssemblyMeetingRequest,
  UpdateAssemblyAgendaItemRequest,
  UpdateAssemblyMeetingRequest,
  UpdateAssemblyMotionStatusRequest,
  VoteOutcome,
} from "@civitas/contracts";
import {
  DECIDED_ASSEMBLY_MOTION_STATUSES,
  PUBLIC_ASSEMBLY_MEETING_STATUSES,
  nextMeetingStatus,
  nextMotionStatus,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const MEETING_COLUMNS = `id, title, description, type, starts_at, location,
  status, minutes_document_id, published_at, version, created_at, updated_at`;

interface MeetingRow {
  id: string;
  title: string;
  description: string | null;
  type: AssemblyMeeting["type"];
  starts_at: Date;
  location: string | null;
  status: AssemblyMeetingStatus;
  minutes_document_id: string | null;
  published_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapMeeting(row: MeetingRow): AssemblyMeeting {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    type: row.type,
    startsAt: row.starts_at.toISOString(),
    location: row.location,
    status: row.status,
    minutesDocumentId: row.minutes_document_id,
    publishedAt: row.published_at?.toISOString() ?? null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const ITEM_COLUMNS = `id, meeting_id, position, title, description,
  related_proposal_id, status, version, created_at, updated_at`;

interface AgendaItemRow {
  id: string;
  meeting_id: string;
  position: number;
  title: string;
  description: string | null;
  related_proposal_id: string | null;
  status: AssemblyAgendaItem["status"];
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapAgendaItem(row: AgendaItemRow): AssemblyAgendaItem {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    position: row.position,
    title: row.title,
    description: row.description,
    relatedProposalId: row.related_proposal_id,
    status: row.status,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

interface MotionRow {
  id: string;
  agenda_item_id: string;
  meeting_id: string;
  text: string;
  text_version: number;
  status: AssemblyMotionStatus;
  decision_text: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const MOTION_SELECT = `m.id, m.agenda_item_id, i.meeting_id,
  (SELECT v.text FROM assembly_motion_versions v
   WHERE v.motion_id = m.id AND v.tenant_id = m.tenant_id
   ORDER BY v.version_number DESC LIMIT 1) AS text,
  (SELECT coalesce(max(v.version_number), 0) FROM assembly_motion_versions v
   WHERE v.motion_id = m.id AND v.tenant_id = m.tenant_id) AS text_version,
  m.status, m.decision_text, m.version, m.created_at, m.updated_at`;

function mapMotion(row: MotionRow): AssemblyMotion {
  return {
    id: row.id,
    agendaItemId: row.agenda_item_id,
    meetingId: row.meeting_id,
    text: row.text,
    textVersion: row.text_version,
    status: row.status,
    decisionText: row.decision_text,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const RECORD_COLUMNS = `id, motion_id, outcome, votes_for, votes_against,
  abstentions, recorded_at, published_at`;

interface VotingRecordRow {
  id: string;
  motion_id: string;
  outcome: VoteOutcome;
  votes_for: number;
  votes_against: number;
  abstentions: number;
  recorded_at: Date;
  published_at: Date | null;
}

function mapVotingRecord(row: VotingRecordRow): AssemblyVotingRecord {
  return {
    id: row.id,
    motionId: row.motion_id,
    outcome: row.outcome,
    votesFor: row.votes_for,
    votesAgainst: row.votes_against,
    abstentions: row.abstentions,
    recordedAt: row.recorded_at.toISOString(),
    publishedAt: row.published_at?.toISOString() ?? null,
  };
}

interface MotionVersionRow {
  id: string;
  motion_id: string;
  version_number: number;
  text: string;
  editor_id: string;
  reason: string | null;
  created_at: Date;
}

function mapMotionVersion(row: MotionVersionRow): AssemblyMotionVersion {
  return {
    id: row.id,
    motionId: row.motion_id,
    versionNumber: row.version_number,
    text: row.text,
    editorId: row.editor_id,
    reason: row.reason,
    createdAt: row.created_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

async function selectMeeting(
  client: PoolClient,
  tenantId: string,
  id: string,
  lock = false,
): Promise<MeetingRow> {
  const result = await client.query<MeetingRow>(
    `SELECT ${MEETING_COLUMNS} FROM assembly_meetings
     WHERE id = $1 AND tenant_id = $2 ${lock ? "FOR UPDATE" : ""}`,
    [id, tenantId],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Assembly meeting not found");
  return row;
}

async function selectAgendaItem(
  client: PoolClient,
  tenantId: string,
  meetingId: string,
  itemId: string,
  lock = false,
): Promise<AgendaItemRow> {
  const result = await client.query<AgendaItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM assembly_agenda_items
     WHERE id = $1 AND tenant_id = $2 AND meeting_id = $3 ${
       lock ? "FOR UPDATE" : ""
     }`,
    [itemId, tenantId, meetingId],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Agenda item not found");
  return row;
}

/** Resolves a motion inside one meeting of this tenant; anything else 404s. */
async function selectMotion(
  client: PoolClient,
  tenantId: string,
  meetingId: string,
  itemId: string,
  motionId: string,
  lock = false,
): Promise<{ row: MotionRow; meetingStatus: AssemblyMeetingStatus }> {
  const result = await client.query<
    MotionRow & { meeting_status: AssemblyMeetingStatus }
  >(
    // The row lock is taken on the motion itself; the join only resolves the
    // meeting for the publication gate and the 404 boundary.
    `SELECT ${MOTION_SELECT}, mt.status AS meeting_status
     FROM assembly_motions m
     JOIN assembly_agenda_items i
       ON i.id = m.agenda_item_id AND i.tenant_id = m.tenant_id
     JOIN assembly_meetings mt
       ON mt.id = i.meeting_id AND mt.tenant_id = m.tenant_id
     WHERE m.id = $1 AND m.tenant_id = $2 AND i.meeting_id = $3
       AND m.agenda_item_id = $4
     ${lock ? "FOR UPDATE OF m" : ""}`,
    [motionId, tenantId, meetingId, itemId],
  );
  const found = result.rows[0];
  if (!found) throw new NotFoundError("Motion not found");
  const { meeting_status: meetingStatus, ...row } = found;
  return { row, meetingStatus };
}

export async function listAssemblyMeetings(
  pool: Pool,
  context: TenantContext,
): Promise<AssemblyMeeting[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<MeetingRow>(
      `SELECT ${MEETING_COLUMNS} FROM assembly_meetings
       WHERE tenant_id = $1
       ORDER BY starts_at DESC, created_at DESC, id DESC
       LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map(mapMeeting);
  });
}

/**
 * Meeting detail with its agenda in position order, each motion at its latest
 * text version, and its aggregate voting records. The public variant filters
 * in SQL: only published/completed/archived meetings exist, and only voting
 * records whose own published_at is set are loaded.
 */
async function loadMeetingDetail(
  client: PoolClient,
  tenantId: string,
  id: string,
  publicOnly: boolean,
): Promise<AssemblyMeetingDetail> {
  let meeting: AssemblyMeeting;
  if (publicOnly) {
    const result = await client.query<MeetingRow>(
      `SELECT ${MEETING_COLUMNS} FROM assembly_meetings
       WHERE id = $1 AND tenant_id = $2 AND status = ANY($3::text[])`,
      [id, tenantId, [...PUBLIC_ASSEMBLY_MEETING_STATUSES]],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Assembly meeting not found");
    meeting = mapMeeting(row);
  } else {
    meeting = mapMeeting(await selectMeeting(client, tenantId, id));
  }
  const items = await client.query<AgendaItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM assembly_agenda_items
     WHERE meeting_id = $1 AND tenant_id = $2
     ORDER BY position ASC, created_at ASC, id ASC
     LIMIT 500`,
    [id, tenantId],
  );
  const itemIds = items.rows.map((row) => row.id);
  let motionRows: MotionRow[] = [];
  if (itemIds.length > 0) {
    motionRows = (
      await client.query<MotionRow>(
        `SELECT ${MOTION_SELECT}
         FROM assembly_motions m
         JOIN assembly_agenda_items i
           ON i.id = m.agenda_item_id AND i.tenant_id = m.tenant_id
         WHERE m.tenant_id = $1 AND m.agenda_item_id = ANY($2::uuid[])
         ORDER BY m.created_at ASC, m.id ASC`,
        [tenantId, itemIds],
      )
    ).rows;
  }
  const motionIds = motionRows.map((row) => row.id);
  let recordRows: VotingRecordRow[] = [];
  if (motionIds.length > 0) {
    recordRows = (
      await client.query<VotingRecordRow>(
        `SELECT ${RECORD_COLUMNS} FROM assembly_voting_records
         WHERE tenant_id = $1 AND motion_id = ANY($2::uuid[])
         ${publicOnly ? "AND published_at IS NOT NULL" : ""}
         ORDER BY recorded_at ASC, id ASC`,
        [tenantId, motionIds],
      )
    ).rows;
  }
  const recordsByMotion = new Map<string, AssemblyVotingRecord[]>();
  for (const row of recordRows) {
    const list = recordsByMotion.get(row.motion_id) ?? [];
    list.push(mapVotingRecord(row));
    recordsByMotion.set(row.motion_id, list);
  }
  const motionsByItem = new Map<
    string,
    AssemblyMeetingDetail["agendaItems"][number]["motions"]
  >();
  for (const row of motionRows) {
    const list = motionsByItem.get(row.agenda_item_id) ?? [];
    list.push({
      ...mapMotion(row),
      votingRecords: recordsByMotion.get(row.id) ?? [],
    });
    motionsByItem.set(row.agenda_item_id, list);
  }
  const agendaItems: AssemblyAgendaItemDetail[] = items.rows.map((row) => ({
    ...mapAgendaItem(row),
    motions: motionsByItem.get(row.id) ?? [],
  }));
  return { ...meeting, agendaItems };
}

/**
 * Staff detail: the meeting with its agenda in position order, each motion at
 * its latest text version, and its aggregate voting records.
 */
export async function getAssemblyMeeting(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<AssemblyMeetingDetail> {
  return withTenantTransaction(pool, tenantScope(context), async (client) =>
    loadMeetingDetail(client, context.tenantId, id, false),
  );
}

export function mapPublicMeeting(
  meeting: AssemblyMeeting,
): PublicAssemblyMeeting {
  return {
    id: meeting.id,
    title: meeting.title,
    description: meeting.description,
    type: meeting.type,
    startsAt: meeting.startsAt,
    location: meeting.location,
    status: meeting.status as PublicAssemblyMeeting["status"],
    publishedAt: meeting.publishedAt,
  };
}

/**
 * Public read path: the tenant comes from the verified host only. Draft and
 * scheduled meetings never appear; agenda items and motions follow the
 * meeting, and voting records were already filtered to published ones by the
 * loader.
 */
export async function listPublicAssemblyMeetings(
  pool: Pool,
  tenantId: string,
): Promise<PublicAssemblyMeeting[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<MeetingRow>(
        `SELECT ${MEETING_COLUMNS} FROM assembly_meetings
         WHERE tenant_id = $1 AND status = ANY($2::text[])
         ORDER BY starts_at DESC, created_at DESC, id DESC
         LIMIT 200`,
        [tenantId, [...PUBLIC_ASSEMBLY_MEETING_STATUSES]],
      );
      return result.rows.map((row) => mapPublicMeeting(mapMeeting(row)));
    },
  );
}

export interface PublicAssemblyMeetingInternal {
  meeting: AssemblyMeeting;
  agendaItems: PublicAssemblyAgendaItem[];
}

/**
 * Public detail without the public minutes link: the staff meeting is
 * returned alongside so the route can resolve minutes through the documents
 * service's public route without ever exposing the internal document id.
 */
export async function getPublicAssemblyMeeting(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<PublicAssemblyMeetingInternal> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const detail = await loadMeetingDetail(client, tenantId, id, true);
      const { agendaItems, ...meeting } = detail;
      return {
        meeting,
        agendaItems: agendaItems.map((item) => ({
          id: item.id,
          meetingId: item.meetingId,
          position: item.position,
          title: item.title,
          description: item.description,
          status: item.status,
          motions: item.motions.map((motion) => ({
            id: motion.id,
            agendaItemId: motion.agendaItemId,
            meetingId: motion.meetingId,
            text: motion.text,
            status: motion.status,
            decisionText: motion.decisionText,
            votingRecords: motion.votingRecords
              .filter((record) => record.publishedAt !== null)
              .map((record) => ({
                id: record.id,
                motionId: record.motionId,
                outcome: record.outcome,
                votesFor: record.votesFor,
                votesAgainst: record.votesAgainst,
                abstentions: record.abstentions,
                publishedAt: record.publishedAt as string,
              })),
          })),
        })),
      };
    },
  );
}

export async function createAssemblyMeeting(
  pool: Pool,
  context: TenantContext,
  input: CreateAssemblyMeetingRequest,
): Promise<AssemblyMeeting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<MeetingRow>(
      `INSERT INTO assembly_meetings
         (tenant_id, title, description, type, starts_at, location,
          minutes_document_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${MEETING_COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.description ?? null,
        input.type,
        input.startsAt,
        input.location ?? null,
        input.minutesDocumentId ?? null,
        context.userId,
      ],
    );
    return mapMeeting(result.rows[0]!);
  });
}

export async function updateAssemblyMeeting(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateAssemblyMeetingRequest,
): Promise<AssemblyMeeting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const current = await selectMeeting(client, context.tenantId, id, true);
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Assembly meeting was modified by another request");
    }
    const result = await client.query<MeetingRow>(
      `UPDATE assembly_meetings
       SET title = $3, description = $4, type = $5, starts_at = $6,
           location = $7, minutes_document_id = $8,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${MEETING_COLUMNS}`,
      [
        id,
        context.tenantId,
        input.title ?? current.title,
        input.description ?? current.description,
        input.type ?? current.type,
        input.startsAt ?? current.starts_at.toISOString(),
        input.location ?? current.location,
        input.minutesDocumentId === undefined
          ? current.minutes_document_id
          : input.minutesDocumentId,
      ],
    );
    return mapMeeting(result.rows[0]!);
  });
}

export async function transitionAssemblyMeeting(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: TransitionAssemblyMeetingRequest,
): Promise<AssemblyMeeting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const current = await selectMeeting(client, context.tenantId, id, true);
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Assembly meeting was modified by another request");
    }
    let target: AssemblyMeetingStatus;
    try {
      target = nextMeetingStatus(current.status, input.status);
    } catch {
      throw new ConflictError(
        `Invalid meeting transition: ${current.status} cannot become ${input.status}`,
      );
    }
    const result = await client.query<MeetingRow>(
      `UPDATE assembly_meetings
       SET status = $3,
           published_at = CASE WHEN $3 = 'published' THEN now()
                               ELSE published_at END,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${MEETING_COLUMNS}`,
      [id, context.tenantId, target],
    );
    if (target === "published" && current.status !== "published") {
      // Staff hint only: no minutes content, no motion text.
      const event = {
        eventType: "participation.meeting.published",
        tenantId: context.tenantId,
        actorId: context.userId,
        meetingId: id,
        correlationId: randomUUID(),
        occurredAt: new Date().toISOString(),
      };
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, event.eventType, event],
      );
    }
    return mapMeeting(result.rows[0]!);
  });
}

export async function createAgendaItem(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  input: CreateAssemblyAgendaItemRequest,
): Promise<AssemblyAgendaItem> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await selectMeeting(client, context.tenantId, meetingId);
    if (input.relatedProposalId) {
      const proposal = await client.query(
        "SELECT id FROM proposals WHERE id = $1 AND tenant_id = $2",
        [input.relatedProposalId, context.tenantId],
      );
      if (proposal.rowCount === 0) {
        throw new NotFoundError("Related proposal not found");
      }
    }
    const result = await client.query<AgendaItemRow>(
      `INSERT INTO assembly_agenda_items
         (tenant_id, meeting_id, position, title, description,
          related_proposal_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${ITEM_COLUMNS}`,
      [
        context.tenantId,
        meetingId,
        input.position,
        input.title,
        input.description ?? null,
        input.relatedProposalId ?? null,
        input.status ?? "pending",
      ],
    );
    return mapAgendaItem(result.rows[0]!);
  });
}

export async function updateAgendaItem(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  itemId: string,
  input: UpdateAssemblyAgendaItemRequest,
): Promise<AssemblyAgendaItem> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await selectMeeting(client, context.tenantId, meetingId);
    const current = await selectAgendaItem(
      client,
      context.tenantId,
      meetingId,
      itemId,
      true,
    );
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Agenda item was modified by another request");
    }
    if (input.relatedProposalId) {
      const proposal = await client.query(
        "SELECT id FROM proposals WHERE id = $1 AND tenant_id = $2",
        [input.relatedProposalId, context.tenantId],
      );
      if (proposal.rowCount === 0) {
        throw new NotFoundError("Related proposal not found");
      }
    }
    const result = await client.query<AgendaItemRow>(
      `UPDATE assembly_agenda_items
       SET position = $4, title = $5, description = $6,
           related_proposal_id = $7, status = $8,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND meeting_id = $3
       RETURNING ${ITEM_COLUMNS}`,
      [
        itemId,
        context.tenantId,
        meetingId,
        input.position ?? current.position,
        input.title ?? current.title,
        input.description ?? current.description,
        input.relatedProposalId === undefined
          ? current.related_proposal_id
          : input.relatedProposalId,
        input.status ?? current.status,
      ],
    );
    return mapAgendaItem(result.rows[0]!);
  });
}

export async function createMotion(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  itemId: string,
  input: CreateAssemblyMotionRequest,
): Promise<AssemblyMotion> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await selectMeeting(client, context.tenantId, meetingId);
    await selectAgendaItem(client, context.tenantId, meetingId, itemId);
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO assembly_motions
         (tenant_id, agenda_item_id, decision_text, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [
        context.tenantId,
        itemId,
        input.decisionText ?? null,
        context.userId,
      ],
    );
    const motionId = inserted.rows[0]!.id;
    await client.query(
      `INSERT INTO assembly_motion_versions
         (tenant_id, motion_id, version_number, text, editor_id)
       VALUES ($1, $2, 1, $3, $4)`,
      [context.tenantId, motionId, input.text, context.userId],
    );
    const { row } = await selectMotion(
      client,
      context.tenantId,
      meetingId,
      itemId,
      motionId,
    );
    return mapMotion(row);
  });
}

/**
 * Appends the next text version. Earlier versions are never updated or
 * deleted (enforced by a database trigger), and only a draft or submitted
 * motion can still be amended: a decided text is the official record.
 */
export async function amendMotion(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  itemId: string,
  motionId: string,
  input: AmendAssemblyMotionRequest,
): Promise<AssemblyMotion> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const { row: current } = await selectMotion(
      client,
      context.tenantId,
      meetingId,
      itemId,
      motionId,
      true,
    );
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Motion was modified by another request");
    }
    if (current.status !== "draft" && current.status !== "submitted") {
      throw new ConflictError(
        `A motion in state ${current.status} can no longer be amended`,
      );
    }
    await client.query(
      `INSERT INTO assembly_motion_versions
         (tenant_id, motion_id, version_number, text, editor_id, reason)
       SELECT $1, $2,
              coalesce(max(version_number), 0) + 1, $3, $4, $5
       FROM assembly_motion_versions
       WHERE tenant_id = $1 AND motion_id = $2`,
      [
        context.tenantId,
        motionId,
        input.text,
        context.userId,
        input.reason ?? null,
      ],
    );
    await client.query(
      `UPDATE assembly_motions
       SET version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [motionId, context.tenantId],
    );
    const { row } = await selectMotion(
      client,
      context.tenantId,
      meetingId,
      itemId,
      motionId,
    );
    return mapMotion(row);
  });
}

export async function listMotionVersions(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  itemId: string,
  motionId: string,
): Promise<AssemblyMotionVersion[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await selectMotion(client, context.tenantId, meetingId, itemId, motionId);
    const result = await client.query<MotionVersionRow>(
      `SELECT id, motion_id, version_number, text, editor_id, reason,
              created_at
       FROM assembly_motion_versions
       WHERE tenant_id = $1 AND motion_id = $2
       ORDER BY version_number ASC`,
      [context.tenantId, motionId],
    );
    return result.rows.map(mapMotionVersion);
  });
}

export async function transitionMotion(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  itemId: string,
  motionId: string,
  input: UpdateAssemblyMotionStatusRequest,
): Promise<AssemblyMotion> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const { row: current } = await selectMotion(
      client,
      context.tenantId,
      meetingId,
      itemId,
      motionId,
      true,
    );
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Motion was modified by another request");
    }
    try {
      nextMotionStatus(current.status, input.status);
    } catch {
      throw new ConflictError(
        `Invalid motion transition: ${current.status} cannot become ${input.status}`,
      );
    }
    await client.query(
      `UPDATE assembly_motions
       SET status = $3,
           decision_text = coalesce($4, decision_text),
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [motionId, context.tenantId, input.status, input.decisionText ?? null],
    );
    const { row } = await selectMotion(
      client,
      context.tenantId,
      meetingId,
      itemId,
      motionId,
    );
    return mapMotion(row);
  });
}

/**
 * Records the official aggregate outcome of a motion's vote. Strict gate:
 * the motion must be in a decided state (approved or rejected) and its
 * meeting must be publicly published, completed or archived — a "published,
 * decided motion". Anything else fails closed with 409. Counts were already
 * validated as non-negative integers by the request schema.
 */
export async function recordVotingRecord(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  itemId: string,
  motionId: string,
  input: CreateAssemblyVotingRecordRequest,
): Promise<AssemblyVotingRecord> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const { row: motion, meetingStatus } = await selectMotion(
      client,
      context.tenantId,
      meetingId,
      itemId,
      motionId,
      true,
    );
    const decided = (
      DECIDED_ASSEMBLY_MOTION_STATUSES as readonly string[]
    ).includes(motion.status);
    const published = (
      PUBLIC_ASSEMBLY_MEETING_STATUSES as readonly string[]
    ).includes(meetingStatus);
    if (!decided || !published) {
      throw new ConflictError(
        "A voting record can only be recorded for a decided motion of a published meeting",
      );
    }
    const existing = await client.query(
      `SELECT id FROM assembly_voting_records
       WHERE tenant_id = $1 AND motion_id = $2`,
      [context.tenantId, motionId],
    );
    if (existing.rowCount !== 0) {
      throw new ConflictError("This motion already has a voting record");
    }
    const result = await client.query<VotingRecordRow>(
      `INSERT INTO assembly_voting_records
         (tenant_id, motion_id, outcome, votes_for, votes_against,
          abstentions, recorded_by, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${RECORD_COLUMNS}`,
      [
        context.tenantId,
        motionId,
        input.outcome,
        input.votesFor,
        input.votesAgainst,
        input.abstentions,
        context.userId,
        input.publishedAt ?? null,
      ],
    );
    const record = mapVotingRecord(result.rows[0]!);
    // Staff hint only: aggregate outcome, no counts beyond the result itself.
    const event = {
      eventType: "participation.resolution.recorded",
      tenantId: context.tenantId,
      actorId: context.userId,
      meetingId,
      motionId,
      recordId: record.id,
      outcome: record.outcome,
      correlationId: randomUUID(),
      occurredAt: new Date().toISOString(),
    };
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return record;
  });
}

/** Publishes a recorded outcome; its own published_at gates public visibility. */
export async function publishVotingRecord(
  pool: Pool,
  context: TenantContext,
  meetingId: string,
  itemId: string,
  motionId: string,
  recordId: string,
): Promise<AssemblyVotingRecord> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await selectMotion(client, context.tenantId, meetingId, itemId, motionId);
    const result = await client.query<VotingRecordRow>(
      `UPDATE assembly_voting_records
       SET published_at = coalesce(published_at, now())
       WHERE id = $1 AND tenant_id = $2 AND motion_id = $3
       RETURNING ${RECORD_COLUMNS}`,
      [recordId, context.tenantId, motionId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Voting record not found");
    return mapVotingRecord(row);
  });
}
