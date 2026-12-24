import type { Pool, PoolClient } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  CreateProposalAssessmentRequest,
  EditProposalRequest,
  ProposalAssessment,
  ProposalCategory,
  ProposalDocument,
  ProposalRevision,
  ProposalStatus,
  StaffProposal,
  StaffProposalDetail,
  UpdateProposalStatusRequest,
} from "@civitas/contracts";
import { nextProposalStatus } from "@civitas/contracts";
import { buildParticipationEvent, insertParticipationEvent } from "./events.ts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

/**
 * The staff projection of a proposal: the full record plus the evaluation
 * summary. Internal notes and assessor identities live in the detail only.
 */
const STAFF_COLUMNS = `p.id, p.cycle_id, p.reference, p.title, p.description,
  p.category, p.estimated_cost_cents, p.geometry_lon, p.geometry_lat,
  p.status, p.version, p.submitted_at, p.created_at, p.updated_at,
  EXISTS (SELECT 1 FROM proposal_revisions r WHERE r.proposal_id = p.id)
    AS revised,
  (SELECT count(*) FROM proposal_assessments a WHERE a.proposal_id = p.id)
    ::int AS assessment_count`;

interface StaffProposalRow {
  id: string;
  cycle_id: string;
  reference: string;
  title: string;
  description: string;
  category: ProposalCategory;
  estimated_cost_cents: string | null;
  geometry_lon: number | null;
  geometry_lat: number | null;
  status: ProposalStatus;
  version: number;
  submitted_at: Date;
  created_at: Date;
  updated_at: Date;
  revised: boolean;
  assessment_count: number;
}

function mapStaffProposal(row: StaffProposalRow): StaffProposal {
  return {
    id: row.id,
    cycleId: row.cycle_id,
    reference: row.reference,
    title: row.title,
    description: row.description,
    category: row.category,
    estimatedCostCents:
      row.estimated_cost_cents === null
        ? null
        : Number(row.estimated_cost_cents),
    geometry:
      row.geometry_lon === null || row.geometry_lat === null
        ? null
        : { lon: row.geometry_lon, lat: row.geometry_lat },
    status: row.status,
    version: row.version,
    submittedAt: row.submitted_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    revised: row.revised,
    assessmentCount: row.assessment_count,
  };
}

interface AssessmentRow {
  id: string;
  proposal_id: string;
  feasibility: ProposalAssessment["feasibility"];
  eligibility: ProposalAssessment["eligibility"];
  estimated_cost_cents: string | null;
  internal_notes: string | null;
  decision: ProposalAssessment["decision"];
  assessor_id: string;
  created_at: Date;
}

function mapAssessment(row: AssessmentRow): ProposalAssessment {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    feasibility: row.feasibility,
    eligibility: row.eligibility,
    estimatedCostCents:
      row.estimated_cost_cents === null
        ? null
        : Number(row.estimated_cost_cents),
    internalNotes: row.internal_notes,
    decision: row.decision,
    assessorId: row.assessor_id,
    createdAt: row.created_at.toISOString(),
  };
}

interface RevisionRow {
  id: string;
  proposal_id: string;
  title: string;
  description: string;
  category: ProposalCategory;
  estimated_cost_cents: string | null;
  editor_id: string;
  reason: string;
  created_at: Date;
}

function mapRevision(row: RevisionRow): ProposalRevision {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    title: row.title,
    description: row.description,
    category: row.category,
    estimatedCostCents:
      row.estimated_cost_cents === null
        ? null
        : Number(row.estimated_cost_cents),
    editorId: row.editor_id,
    reason: row.reason,
    createdAt: row.created_at.toISOString(),
  };
}

interface DocumentRow {
  document_id: string;
  linked_by: string;
  linked_at: Date;
}

function mapDocument(row: DocumentRow): ProposalDocument {
  return {
    documentId: row.document_id,
    linkedBy: row.linked_by,
    linkedAt: row.linked_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

async function selectStaffProposal(
  client: PoolClient,
  tenantId: string,
  id: string,
): Promise<StaffProposal> {
  const result = await client.query<StaffProposalRow>(
    `SELECT ${STAFF_COLUMNS} FROM proposals p
     WHERE p.id = $1 AND p.tenant_id = $2`,
    [id, tenantId],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Proposal not found");
  return mapStaffProposal(row);
}

/** Staff queue: every status of this tenant, oldest submission first. */
export async function listStaffProposals(
  pool: Pool,
  context: TenantContext,
  filters: { status?: ProposalStatus; cycleId?: string } = {},
): Promise<StaffProposal[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<StaffProposalRow>(
      `SELECT ${STAFF_COLUMNS} FROM proposals p
       WHERE p.tenant_id = $1
         AND ($2::text IS NULL OR p.status = $2)
         AND ($3::uuid IS NULL OR p.cycle_id = $3)
       ORDER BY p.submitted_at ASC, p.id ASC
       LIMIT 200`,
      [context.tenantId, filters.status ?? null, filters.cycleId ?? null],
    );
    return result.rows.map(mapStaffProposal);
  });
}

/** Staff detail: the full audit trail of one proposal, never another tenant's. */
export async function getStaffProposal(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<StaffProposalDetail> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const proposal = await selectStaffProposal(client, context.tenantId, id);
    const [assessments, revisions, documents] = await Promise.all([
      client.query<AssessmentRow>(
        `SELECT id, proposal_id, feasibility, eligibility,
                estimated_cost_cents, internal_notes, decision, assessor_id,
                created_at
         FROM proposal_assessments
         WHERE proposal_id = $1 AND tenant_id = $2
         ORDER BY created_at DESC, id DESC`,
        [id, context.tenantId],
      ),
      client.query<RevisionRow>(
        `SELECT id, proposal_id, title, description, category,
                estimated_cost_cents, editor_id, reason, created_at
         FROM proposal_revisions
         WHERE proposal_id = $1 AND tenant_id = $2
         ORDER BY created_at DESC, id DESC`,
        [id, context.tenantId],
      ),
      client.query<DocumentRow>(
        `SELECT document_id, linked_by, linked_at
         FROM proposal_documents
         WHERE proposal_id = $1 AND tenant_id = $2
         ORDER BY linked_at DESC, document_id`,
        [id, context.tenantId],
      ),
    ]);
    return {
      ...proposal,
      assessments: assessments.rows.map(mapAssessment),
      revisions: revisions.rows.map(mapRevision),
      documents: documents.rows.map(mapDocument),
    };
  });
}

/** Appends an assessment; nothing of the assessor reaches the public page. */
export async function assessProposal(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: CreateProposalAssessmentRequest,
): Promise<ProposalAssessment> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const proposal = await client.query(
      "SELECT id FROM proposals WHERE id = $1 AND tenant_id = $2",
      [id, context.tenantId],
    );
    if (proposal.rowCount === 0) throw new NotFoundError("Proposal not found");
    const result = await client.query<AssessmentRow>(
      `INSERT INTO proposal_assessments
         (tenant_id, proposal_id, feasibility, eligibility,
          estimated_cost_cents, internal_notes, decision, assessor_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, proposal_id, feasibility, eligibility,
                 estimated_cost_cents, internal_notes, decision, assessor_id,
                 created_at`,
      [
        context.tenantId,
        id,
        input.feasibility,
        input.eligibility,
        input.estimatedCostCents ?? null,
        input.internalNotes ?? null,
        input.decision,
        context.userId,
      ],
    );
    return mapAssessment(result.rows[0]!);
  });
}

interface ProposalStateRow {
  id: string;
  reference: string;
  status: ProposalStatus;
  version: number;
}

/**
 * Moves a proposal through the documented graph with optimistic concurrency.
 * The reason is required so every move is explainable in the trail; the
 * decision events carry no assessment or internal data.
 */
export async function transitionProposal(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateProposalStatusRequest,
  correlationId: string,
): Promise<StaffProposal> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<ProposalStateRow>(
      `SELECT id, reference, status, version FROM proposals
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Proposal not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Proposal was modified by another request");
    }
    try {
      nextProposalStatus(current.status, input.status);
    } catch {
      throw new ConflictError(
        `Invalid proposal transition: ${current.status} cannot become ${input.status}`,
      );
    }
    await client.query(
      `UPDATE proposals
       SET status = $3, version = version + 1, updated_at = now(),
           published_at = CASE WHEN $3 = 'published' THEN now()
                               ELSE published_at END
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId, input.status],
    );
    if (input.status === "approved" || input.status === "rejected") {
      await insertParticipationEvent(
        client,
        buildParticipationEvent({
          eventType: `participation.proposal.${input.status}`,
          tenantId: context.tenantId,
          actorId: context.userId,
          aggregateType: "proposal",
          aggregateId: id,
          aggregateVersion: current.version + 1,
          correlationId,
          data: {
            proposalId: id,
            reference: current.reference,
            status: input.status,
          },
        }),
      );
    }
    return selectStaffProposal(client, context.tenantId, id);
  });
}

/**
 * Staff edit of the public text. The superseded state is appended to the
 * revision history in the same transaction, so the citizen's original can
 * always be recovered; the current row only ever holds the latest text.
 */
export async function editProposal(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: EditProposalRequest,
): Promise<StaffProposal> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      title: string;
      description: string;
      category: ProposalCategory;
      estimated_cost_cents: string | null;
      version: number;
      status: ProposalStatus;
    }>(
      `SELECT title, description, category, estimated_cost_cents, version,
              status
       FROM proposals WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Proposal not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Proposal was modified by another request");
    }
    if (current.status === "published") {
      throw new ConflictError("A published proposal can no longer be edited");
    }
    const merged = {
      title: input.title ?? current.title,
      description: input.description ?? current.description,
      category: input.category ?? current.category,
      estimatedCostCents:
        input.estimatedCostCents === undefined
          ? current.estimated_cost_cents === null
            ? null
            : Number(current.estimated_cost_cents)
          : input.estimatedCostCents,
    };
    await client.query(
      `INSERT INTO proposal_revisions
         (tenant_id, proposal_id, title, description, category,
          estimated_cost_cents, editor_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        context.tenantId,
        id,
        current.title,
        current.description,
        current.category,
        current.estimated_cost_cents,
        context.userId,
        input.reason,
      ],
    );
    await client.query(
      `UPDATE proposals
       SET title = $3, description = $4, category = $5,
           estimated_cost_cents = $6, version = version + 1,
           updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [
        id,
        context.tenantId,
        merged.title,
        merged.description,
        merged.category,
        merged.estimatedCostCents,
      ],
    );
    return selectStaffProposal(client, context.tenantId, id);
  });
}

/** Links an existing document id; the documents service owns its content. */
export async function linkProposalDocument(
  pool: Pool,
  context: TenantContext,
  id: string,
  documentId: string,
): Promise<ProposalDocument[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const proposal = await client.query(
      "SELECT id FROM proposals WHERE id = $1 AND tenant_id = $2",
      [id, context.tenantId],
    );
    if (proposal.rowCount === 0) throw new NotFoundError("Proposal not found");
    await client.query(
      `INSERT INTO proposal_documents
         (tenant_id, proposal_id, document_id, linked_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (proposal_id, document_id) DO NOTHING`,
      [context.tenantId, id, documentId, context.userId],
    );
    const result = await client.query<DocumentRow>(
      `SELECT document_id, linked_by, linked_at
       FROM proposal_documents
       WHERE proposal_id = $1 AND tenant_id = $2
       ORDER BY linked_at DESC, document_id`,
      [id, context.tenantId],
    );
    return result.rows.map(mapDocument);
  });
}

/**
 * Crosses the public boundary. Only an approved proposal can be published;
 * a rejected or stale one fails closed.
 */
export async function publishProposal(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<StaffProposal> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<ProposalStateRow>(
      `SELECT id, reference, status, version FROM proposals
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Proposal not found");
    if (current.status !== "approved") {
      throw new ConflictError(
        `Only an approved proposal can be published (current: ${current.status})`,
      );
    }
    await client.query(
      `UPDATE proposals
       SET status = 'published', published_at = now(), version = version + 1,
           updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    return selectStaffProposal(client, context.tenantId, id);
  });
}
