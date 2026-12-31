import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  AccessibilityFeedbackCreated,
  ConsultationComment,
  ContractStatus,
  CreateAccessibilityFeedbackRequest,
  CreateConsultationCommentRequest,
  CreateInformationRequest,
  CreateKpiIndicatorRequest,
  CreateProgrammeProjectRequest,
  CreateTransparencyContractRequest,
  CreateWhistleblowingReportRequest,
  InformationRequestCreated,
  InformationRequestStatus,
  InformationRequestStatusResult,
  KpiIndicator,
  KpiValue,
  ProgrammeProject,
  PublicTransparency,
  RecordKpiValueRequest,
  TransparencyContract,
  WhistleblowingReportCreated,
  WhistleblowingStatus,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  ConflictError,
  decryptField,
  encryptField,
  NotFoundError,
  ServiceUnavailableError,
} from "@civitas/service-kit";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
function publicScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}
function requireKey(keyBase64: string): string {
  if (!keyBase64) {
    throw new ServiceUnavailableError(
      "Sensitive registers require FIELD_ENCRYPTION_KEY_BASE64 on this deployment",
    );
  }
  return keyBase64;
}
function trackingCode(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

// ─── Contracts ───────────────────────────────────────────────────────────────

const CONTRACT_COLUMNS = `id, title, contractor_name, procedure_type, amount_cents,
  status, notice, base_url, start_date, end_date, version, created_at, updated_at`;

interface ContractRow {
  id: string;
  title: string;
  contractor_name: string;
  procedure_type: string;
  amount_cents: string;
  status: ContractStatus;
  notice: string | null;
  base_url: string | null;
  start_date: Date | null;
  end_date: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapContract(row: ContractRow): TransparencyContract {
  return {
    id: row.id,
    title: row.title,
    contractorName: row.contractor_name,
    procedureType: row.procedure_type,
    amountCents: Number(row.amount_cents),
    status: row.status,
    notice: row.notice,
    baseUrl: row.base_url,
    startDate: row.start_date ? row.start_date.toISOString().slice(0, 10) : null,
    endDate: row.end_date ? row.end_date.toISOString().slice(0, 10) : null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createTransparencyContract(
  pool: Pool,
  context: TenantContext,
  input: CreateTransparencyContractRequest,
): Promise<TransparencyContract> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ContractRow>(
      `INSERT INTO transparency_contracts
         (tenant_id, title, contractor_name, procedure_type, amount_cents, status,
          notice, base_url, start_date, end_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING ${CONTRACT_COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.contractorName,
        input.procedureType,
        input.amountCents,
        input.status,
        input.notice ?? null,
        input.baseUrl ?? null,
        input.startDate ?? null,
        input.endDate ?? null,
        context.userId,
      ],
    );
    return mapContract(result.rows[0]!);
  });
}

export async function listTransparencyContracts(
  pool: Pool,
  context: TenantContext,
): Promise<TransparencyContract[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ContractRow>(
      `SELECT ${CONTRACT_COLUMNS} FROM transparency_contracts
        WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 500`,
      [context.tenantId],
    );
    return result.rows.map(mapContract);
  });
}

// ─── KPIs ────────────────────────────────────────────────────────────────────

interface IndicatorRow {
  id: string;
  code: string;
  name: string;
  unit: string;
  target_value: number | null;
  sdg_goal: number | null;
  active: boolean;
}
interface KpiValueRow {
  indicator_id: string;
  period_label: string;
  value: number;
  recorded_at: Date;
}

async function loadIndicators(
  client: PoolClient,
  tenantId: string,
): Promise<KpiIndicator[]> {
  const indicators = await client.query<IndicatorRow>(
    `SELECT id, code, name, unit, target_value, sdg_goal, active
       FROM kpi_indicators WHERE tenant_id = $1 ORDER BY code`,
    [tenantId],
  );
  if (indicators.rows.length === 0) return [];
  const values = await client.query<KpiValueRow>(
    `SELECT indicator_id, period_label, value, recorded_at FROM kpi_values
      WHERE tenant_id = $1 ORDER BY recorded_at DESC`,
    [tenantId],
  );
  const byIndicator = new Map<string, KpiValue[]>();
  for (const row of values.rows) {
    const list = byIndicator.get(row.indicator_id) ?? [];
    list.push({
      periodLabel: row.period_label,
      value: Number(row.value),
      recordedAt: row.recorded_at.toISOString(),
    });
    byIndicator.set(row.indicator_id, list);
  }
  return indicators.rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    unit: row.unit,
    targetValue: row.target_value === null ? null : Number(row.target_value),
    sdgGoal: row.sdg_goal,
    active: row.active,
    values: byIndicator.get(row.id) ?? [],
  }));
}

export async function createKpiIndicator(
  pool: Pool,
  context: TenantContext,
  input: CreateKpiIndicatorRequest,
): Promise<KpiIndicator> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<IndicatorRow>(
        `INSERT INTO kpi_indicators (tenant_id, code, name, unit, target_value, sdg_goal, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id, code, name, unit, target_value, sdg_goal, active`,
        [
          context.tenantId,
          input.code,
          input.name,
          input.unit,
          input.targetValue ?? null,
          input.sdgGoal ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0]!;
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        unit: row.unit,
        targetValue: row.target_value === null ? null : Number(row.target_value),
        sdgGoal: row.sdg_goal,
        active: row.active,
        values: [],
      };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictError("An indicator with this code already exists");
      }
      throw error;
    }
  });
}

export async function recordKpiValue(
  pool: Pool,
  context: TenantContext,
  indicatorId: string,
  input: RecordKpiValueRequest,
): Promise<KpiValue> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const found = await client.query(
      `SELECT id FROM kpi_indicators WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, indicatorId],
    );
    if (found.rows.length === 0) throw new NotFoundError("Indicator not found");
    try {
      const result = await client.query<KpiValueRow>(
        `INSERT INTO kpi_values (tenant_id, indicator_id, period_label, value, recorded_by)
         VALUES ($1,$2,$3,$4,$5)
         RETURNING indicator_id, period_label, value, recorded_at`,
        [context.tenantId, indicatorId, input.periodLabel, input.value, context.userId],
      );
      const row = result.rows[0]!;
      return {
        periodLabel: row.period_label,
        value: Number(row.value),
        recordedAt: row.recorded_at.toISOString(),
      };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictError("A value already exists for this period");
      }
      throw error;
    }
  });
}

export async function listKpiIndicators(
  pool: Pool,
  context: TenantContext,
): Promise<KpiIndicator[]> {
  return withTenantTransaction(pool, scope(context), (client) =>
    loadIndicators(client, context.tenantId),
  );
}

// ─── Programme projects ──────────────────────────────────────────────────────

const PROJECT_COLUMNS = `id, title, description, status, budget_cents, executed_cents,
  parish, lon, lat, created_at, updated_at`;

interface ProjectRow {
  id: string;
  title: string;
  description: string;
  status: ProgrammeProject["status"];
  budget_cents: string;
  executed_cents: string;
  parish: string | null;
  lon: number | null;
  lat: number | null;
  created_at: Date;
  updated_at: Date;
}

function mapProject(row: ProjectRow): ProgrammeProject {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    budgetCents: Number(row.budget_cents),
    executedCents: Number(row.executed_cents),
    parish: row.parish,
    lon: row.lon === null ? null : Number(row.lon),
    lat: row.lat === null ? null : Number(row.lat),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createProgrammeProject(
  pool: Pool,
  context: TenantContext,
  input: CreateProgrammeProjectRequest,
): Promise<ProgrammeProject> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ProjectRow>(
      `INSERT INTO programme_projects
         (tenant_id, title, description, status, budget_cents, executed_cents, parish, lon, lat, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING ${PROJECT_COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.description,
        input.status,
        input.budgetCents,
        input.executedCents,
        input.parish ?? null,
        input.lon ?? null,
        input.lat ?? null,
        context.userId,
      ],
    );
    return mapProject(result.rows[0]!);
  });
}

export async function listProgrammeProjects(
  pool: Pool,
  context: TenantContext,
): Promise<ProgrammeProject[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ProjectRow>(
      `SELECT ${PROJECT_COLUMNS} FROM programme_projects
        WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 500`,
      [context.tenantId],
    );
    return result.rows.map(mapProject);
  });
}

// ─── Public transparency aggregate ───────────────────────────────────────────

export async function getPublicTransparency(
  pool: Pool,
  tenantId: string,
): Promise<PublicTransparency> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const contracts = await client.query<ContractRow>(
      `SELECT ${CONTRACT_COLUMNS} FROM transparency_contracts
        WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200`,
      [tenantId],
    );
    const projects = await client.query<ProjectRow>(
      `SELECT ${PROJECT_COLUMNS} FROM programme_projects
        WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200`,
      [tenantId],
    );
    return {
      contracts: contracts.rows.map(mapContract),
      indicators: await loadIndicators(client, tenantId),
      projects: projects.rows.map(mapProject),
    };
  });
}

// ─── Consultation comments ───────────────────────────────────────────────────

interface CommentRow {
  id: string;
  target_type: ConsultationComment["targetType"];
  target_id: string;
  author_name: string;
  body: string;
  status: ConsultationComment["status"];
  created_at: Date;
}

function mapComment(row: CommentRow): ConsultationComment {
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    authorName: row.author_name,
    body: row.body,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createConsultationComment(
  pool: Pool,
  tenantId: string,
  input: CreateConsultationCommentRequest,
): Promise<ConsultationComment> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<CommentRow>(
      `INSERT INTO consultation_comments (tenant_id, target_type, target_id, author_name, body)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, target_type, target_id, author_name, body, status, created_at`,
      [tenantId, input.targetType, input.targetId, input.authorName, input.body],
    );
    return mapComment(result.rows[0]!);
  });
}

export async function listPublicConsultationComments(
  pool: Pool,
  tenantId: string,
  targetType: string,
  targetId: string,
): Promise<ConsultationComment[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<CommentRow>(
      `SELECT id, target_type, target_id, author_name, body, status, created_at
         FROM consultation_comments
        WHERE tenant_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'published'
        ORDER BY created_at ASC, id ASC LIMIT 200`,
      [tenantId, targetType, targetId],
    );
    return result.rows.map(mapComment);
  });
}

export async function listConsultationQueue(
  pool: Pool,
  context: TenantContext,
  status: string,
): Promise<ConsultationComment[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<CommentRow>(
      `SELECT id, target_type, target_id, author_name, body, status, created_at
         FROM consultation_comments
        WHERE tenant_id = $1 AND status = $2
        ORDER BY created_at ASC, id ASC LIMIT 200`,
      [context.tenantId, status],
    );
    return result.rows.map(mapComment);
  });
}

export async function moderateConsultationComment(
  pool: Pool,
  context: TenantContext,
  id: string,
  decision: "published" | "rejected",
): Promise<ConsultationComment> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<CommentRow>(
      `UPDATE consultation_comments SET status = $3
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, target_type, target_id, author_name, body, status, created_at`,
      [context.tenantId, id, decision],
    );
    if (result.rows.length === 0) throw new NotFoundError("Comment not found");
    return mapComment(result.rows[0]!);
  });
}

// ─── Whistleblowing (RGPC) ───────────────────────────────────────────────────

function pinHash(code: string, pin: string): string {
  return createHash("sha256").update(`${code}:${pin}`).digest("hex");
}

export async function createWhistleblowingReport(
  pool: Pool,
  tenantId: string,
  input: CreateWhistleblowingReportRequest,
  keyBase64: string,
): Promise<WhistleblowingReportCreated> {
  const key = requireKey(keyBase64);
  const code = trackingCode("DEN");
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      status: string;
      feedback_due_at: Date;
      created_at: Date;
    }>(
      `INSERT INTO whistleblowing_reports (tenant_id, code, pin_hash, category, body_enc, feedback_due_at)
       VALUES ($1,$2,$3,$4,$5, now() + interval '90 days')
       RETURNING id, code, status, feedback_due_at, created_at`,
      [
        tenantId,
        code,
        pinHash(code, input.pin),
        input.category,
        encryptField(input.body, key),
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      feedbackDueAt: row.feedback_due_at.toISOString(),
      createdAt: row.created_at.toISOString(),
    };
  });
}

export async function getWhistleblowingStatus(
  pool: Pool,
  tenantId: string,
  code: string,
  pin: string,
): Promise<WhistleblowingStatus> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      code: string;
      status: WhistleblowingStatus["status"];
      feedback_due_at: Date;
      created_at: Date;
      pin_hash: string;
    }>(
      `SELECT code, status, feedback_due_at, created_at, pin_hash
         FROM whistleblowing_reports WHERE tenant_id = $1 AND code = $2`,
      [tenantId, code],
    );
    const row = result.rows[0];
    if (!row || row.pin_hash !== pinHash(code, pin)) {
      throw new NotFoundError("Report not found");
    }
    return {
      code: row.code,
      status: row.status,
      feedbackDueAt: row.feedback_due_at.toISOString(),
      createdAt: row.created_at.toISOString(),
    };
  });
}

export interface StaffWhistleblowingReport {
  id: string;
  code: string;
  category: string;
  body: string;
  status: string;
  feedbackDueAt: string;
  createdAt: string;
}

export async function listWhistleblowingReports(
  pool: Pool,
  context: TenantContext,
  keyBase64: string,
): Promise<StaffWhistleblowingReport[]> {
  const key = requireKey(keyBase64);
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      category: string;
      body_enc: string;
      status: string;
      feedback_due_at: Date;
      created_at: Date;
    }>(
      `SELECT id, code, category, body_enc, status, feedback_due_at, created_at
         FROM whistleblowing_reports WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      category: row.category,
      body: decryptField(row.body_enc, key),
      status: row.status,
      feedbackDueAt: row.feedback_due_at.toISOString(),
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function transitionWhistleblowingReport(
  pool: Pool,
  context: TenantContext,
  id: string,
  status: "under_review" | "concluded",
): Promise<{ id: string; status: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; status: string }>(
      `UPDATE whistleblowing_reports SET status = $3
        WHERE tenant_id = $1 AND id = $2 RETURNING id, status`,
      [context.tenantId, id, status],
    );
    if (result.rows.length === 0) throw new NotFoundError("Report not found");
    return result.rows[0]!;
  });
}

// ─── LADA information requests ───────────────────────────────────────────────

export async function createInformationRequest(
  pool: Pool,
  tenantId: string,
  input: CreateInformationRequest,
): Promise<InformationRequestCreated> {
  const code = trackingCode("LADA");
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      status: InformationRequestStatus;
      legal_deadline_at: Date;
      created_at: Date;
    }>(
      `INSERT INTO information_requests (tenant_id, code, requester_name, email, subject, body, legal_deadline_at)
       VALUES ($1,$2,$3,$4,$5,$6, now() + interval '30 days')
       RETURNING id, code, status, legal_deadline_at, created_at`,
      [tenantId, code, input.requesterName, input.email, input.subject, input.body],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      legalDeadlineAt: row.legal_deadline_at.toISOString(),
      createdAt: row.created_at.toISOString(),
    };
  });
}

export async function getInformationRequestStatus(
  pool: Pool,
  tenantId: string,
  code: string,
  email: string,
): Promise<InformationRequestStatusResult> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      code: string;
      status: InformationRequestStatus;
      legal_deadline_at: Date;
      answer: string | null;
      created_at: Date;
    }>(
      `SELECT code, status, legal_deadline_at, answer, created_at
         FROM information_requests WHERE tenant_id = $1 AND code = $2 AND email = $3`,
      [tenantId, code, email],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Request not found");
    return {
      code: row.code,
      status: row.status,
      legalDeadlineAt: row.legal_deadline_at.toISOString(),
      answer: row.answer,
      createdAt: row.created_at.toISOString(),
    };
  });
}

export interface StaffInformationRequest {
  id: string;
  code: string;
  requesterName: string;
  email: string;
  subject: string;
  body: string;
  status: InformationRequestStatus;
  legalDeadlineAt: string;
  answer: string | null;
  createdAt: string;
}

export async function listInformationRequests(
  pool: Pool,
  context: TenantContext,
): Promise<StaffInformationRequest[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      requester_name: string;
      email: string;
      subject: string;
      body: string;
      status: InformationRequestStatus;
      legal_deadline_at: Date;
      answer: string | null;
      created_at: Date;
    }>(
      `SELECT id, code, requester_name, email, subject, body, status, legal_deadline_at, answer, created_at
         FROM information_requests WHERE tenant_id = $1
        ORDER BY created_at ASC, id ASC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      requesterName: row.requester_name,
      email: row.email,
      subject: row.subject,
      body: row.body,
      status: row.status,
      legalDeadlineAt: row.legal_deadline_at.toISOString(),
      answer: row.answer,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function respondInformationRequest(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { status: "answered" | "extended" | "refused"; answer?: string },
): Promise<StaffInformationRequest> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      requester_name: string;
      email: string;
      subject: string;
      body: string;
      status: InformationRequestStatus;
      legal_deadline_at: Date;
      answer: string | null;
      created_at: Date;
    }>(
      `UPDATE information_requests
          SET status = $3,
              answer = COALESCE($4, answer),
              legal_deadline_at = CASE WHEN $3 = 'extended'
                THEN legal_deadline_at + interval '30 days' ELSE legal_deadline_at END,
              version = version + 1,
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, code, requester_name, email, subject, body, status, legal_deadline_at, answer, created_at`,
      [context.tenantId, id, input.status, input.answer ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Request not found");
    return {
      id: row.id,
      code: row.code,
      requesterName: row.requester_name,
      email: row.email,
      subject: row.subject,
      body: row.body,
      status: row.status,
      legalDeadlineAt: row.legal_deadline_at.toISOString(),
      answer: row.answer,
      createdAt: row.created_at.toISOString(),
    };
  });
}

// ─── Accessibility feedback ──────────────────────────────────────────────────

export async function createAccessibilityFeedback(
  pool: Pool,
  tenantId: string,
  input: CreateAccessibilityFeedbackRequest,
): Promise<AccessibilityFeedbackCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO accessibility_feedback (tenant_id, page_url, description, contact)
       VALUES ($1,$2,$3,$4) RETURNING id, created_at`,
      [tenantId, input.pageUrl, input.description, input.contact ?? null],
    );
    const row = result.rows[0]!;
    return { id: row.id, createdAt: row.created_at.toISOString() };
  });
}

export async function listAccessibilityFeedback(
  pool: Pool,
  context: TenantContext,
): Promise<
  { id: string; pageUrl: string; description: string; contact: string | null; status: string; createdAt: string }[]
> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      page_url: string;
      description: string;
      contact: string | null;
      status: string;
      created_at: Date;
    }>(
      `SELECT id, page_url, description, contact, status, created_at
         FROM accessibility_feedback WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      pageUrl: row.page_url,
      description: row.description,
      contact: row.contact,
      status: row.status,
      createdAt: row.created_at.toISOString(),
    }));
  });
}
