import { randomBytes } from "node:crypto";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  CreateEnforcementReportRequest,
  CreateUrbanInspectionRequest,
  EnforcementReport,
  SubmitUrbanLicenceRequest,
  UrbanLicenceCreated,
  UrbanLicenceStatusResult,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "@civitas/service-kit";
import { mbCheckDigit } from "./servico.ts";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
function publicScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}
function code(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}
const dateStr = (d: Date) => d.toISOString().slice(0, 10);

// ─── Urban licences ──────────────────────────────────────────────────────────

export async function submitUrbanLicence(
  pool: Pool,
  tenantId: string,
  input: SubmitUrbanLicenceRequest,
): Promise<UrbanLicenceCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      status: UrbanLicenceStatusResult["status"];
      created_at: Date;
    }>(
      `INSERT INTO urban_licences
         (tenant_id, code, applicant_name, applicant_email, kind, works_description,
          address, parish, estimated_cost_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id, code, status, created_at`,
      [
        tenantId,
        code("URB"),
        input.applicantName,
        input.applicantEmail,
        input.kind,
        input.worksDescription,
        input.address,
        input.parish,
        input.estimatedCostCents ?? null,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      createdAt: row.created_at.toISOString(),
    };
  });
}

export async function getUrbanLicenceStatus(
  pool: Pool,
  tenantId: string,
  licenceCode: string,
  email: string,
): Promise<UrbanLicenceStatusResult> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const found = await client.query<{
      code: string;
      kind: UrbanLicenceStatusResult["kind"];
      status: UrbanLicenceStatusResult["status"];
      address: string;
      parish: string;
      decision_note: string | null;
      reference: string | null;
      created_at: Date;
    }>(
      `SELECT l.code, l.kind, l.status, l.address, l.parish, l.decision_note,
              p.reference, l.created_at
         FROM urban_licences l
         LEFT JOIN payment_references p ON p.id = l.payment_reference_id
        WHERE l.tenant_id = $1 AND l.code = $2 AND l.applicant_email = $3`,
      [tenantId, licenceCode, email],
    );
    const row = found.rows[0];
    if (!row) throw new NotFoundError("Licence not found");
    const inspections = await client.query<{
      scheduled_on: Date;
      kind: string;
      result: string;
      notes: string | null;
    }>(
      `SELECT scheduled_on, kind, result, notes FROM urban_inspections
        WHERE tenant_id = $1 AND licence_id = (SELECT id FROM urban_licences WHERE tenant_id = $1 AND code = $2)
        ORDER BY scheduled_on ASC`,
      [tenantId, licenceCode],
    );
    return {
      code: row.code,
      kind: row.kind,
      status: row.status,
      address: row.address,
      parish: row.parish,
      decisionNote: row.decision_note,
      paymentReference: row.reference,
      inspections: inspections.rows.map((i) => ({
        scheduledOn: dateStr(i.scheduled_on),
        kind: i.kind,
        result: i.result,
        notes: i.notes,
      })),
      createdAt: row.created_at.toISOString(),
    };
  });
}

export interface StaffUrbanLicence {
  id: string;
  code: string;
  applicantName: string;
  applicantEmail: string;
  kind: string;
  worksDescription: string;
  address: string;
  parish: string;
  estimatedCostCents: number | null;
  status: string;
  decisionNote: string | null;
  paymentReferenceId: string | null;
  createdAt: string;
}

export async function listUrbanLicences(
  pool: Pool,
  context: TenantContext,
): Promise<StaffUrbanLicence[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      applicant_name: string;
      applicant_email: string;
      kind: string;
      works_description: string;
      address: string;
      parish: string;
      estimated_cost_cents: string | null;
      status: string;
      decision_note: string | null;
      payment_reference_id: string | null;
      created_at: Date;
    }>(
      `SELECT id, code, applicant_name, applicant_email, kind, works_description,
              address, parish, estimated_cost_cents, status, decision_note,
              payment_reference_id, created_at
         FROM urban_licences WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      applicantName: row.applicant_name,
      applicantEmail: row.applicant_email,
      kind: row.kind,
      worksDescription: row.works_description,
      address: row.address,
      parish: row.parish,
      estimatedCostCents:
        row.estimated_cost_cents === null ? null : Number(row.estimated_cost_cents),
      status: row.status,
      decisionNote: row.decision_note,
      paymentReferenceId: row.payment_reference_id,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

function newMbReference(): string {
  const payload = String(randomBytes(4).readUInt32BE(0) % 100_000_000).padStart(8, "0");
  return `${payload}${mbCheckDigit(payload)}`;
}

export async function transitionUrbanLicence(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: {
    status: "in_review" | "approved" | "rejected" | "concluded";
    decisionNote?: string;
    feeCents?: number;
  },
  mbEntity: string,
): Promise<StaffUrbanLicence> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const found = await client.query<{
      id: string;
      code: string;
      applicant_name: string;
      applicant_email: string;
      kind: string;
      works_description: string;
      address: string;
      parish: string;
      estimated_cost_cents: string | null;
      status: string;
      decision_note: string | null;
      payment_reference_id: string | null;
      created_at: Date;
    }>(
      `SELECT id, code, applicant_name, applicant_email, kind, works_description,
              address, parish, estimated_cost_cents, status, decision_note,
              payment_reference_id, created_at
         FROM urban_licences WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [context.tenantId, id],
    );
    const row = found.rows[0];
    if (!row) throw new NotFoundError("Licence not found");

    let paymentReferenceId = row.payment_reference_id;
    if (input.feeCents !== undefined) {
      if (!mbEntity) {
        throw new ServiceUnavailableError(
          "Licence fees require PAYMENTS_MB_ENTITY on this deployment",
        );
      }
      if (input.feeCents <= 0) throw new BadRequestError("feeCents must be positive");
      const reference = newMbReference();
      const payment = await client.query<{ id: string }>(
        `INSERT INTO payment_references
           (tenant_id, entity, reference, description, amount_cents, citizen_email, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          context.tenantId,
          mbEntity,
          reference,
          `Taxa de licenciamento ${row.code}`,
          input.feeCents,
          row.applicant_email,
          context.userId,
        ],
      );
      paymentReferenceId = payment.rows[0]!.id;
    }

    const result = await client.query<{
      id: string;
      code: string;
      applicant_name: string;
      applicant_email: string;
      kind: string;
      works_description: string;
      address: string;
      parish: string;
      estimated_cost_cents: string | null;
      status: string;
      decision_note: string | null;
      payment_reference_id: string | null;
      created_at: Date;
    }>(
      `UPDATE urban_licences
          SET status = $3, decision_note = COALESCE($4, decision_note),
              payment_reference_id = COALESCE($5::uuid, payment_reference_id),
              version = version + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, code, applicant_name, applicant_email, kind, works_description,
                  address, parish, estimated_cost_cents, status, decision_note,
                  payment_reference_id, created_at`,
      [
        context.tenantId,
        id,
        input.status,
        input.decisionNote ?? null,
        paymentReferenceId,
      ],
    );
    const updated = result.rows[0]!;
    return {
      id: updated.id,
      code: updated.code,
      applicantName: updated.applicant_name,
      applicantEmail: updated.applicant_email,
      kind: updated.kind,
      worksDescription: updated.works_description,
      address: updated.address,
      parish: updated.parish,
      estimatedCostCents:
        updated.estimated_cost_cents === null ? null : Number(updated.estimated_cost_cents),
      status: updated.status,
      decisionNote: updated.decision_note,
      paymentReferenceId: updated.payment_reference_id,
      createdAt: updated.created_at.toISOString(),
    };
  });
}

export async function createUrbanInspection(
  pool: Pool,
  context: TenantContext,
  input: CreateUrbanInspectionRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const licence = await client.query(
      `SELECT id FROM urban_licences WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, input.licenceId],
    );
    if (!licence.rows[0]) throw new NotFoundError("Licence not found");
    const result = await client.query<{ id: string }>(
      `INSERT INTO urban_inspections (tenant_id, licence_id, scheduled_on, kind, notes, inspector_id)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [
        context.tenantId,
        input.licenceId,
        input.scheduledOn,
        input.kind,
        input.notes ?? null,
        context.userId,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export async function setUrbanInspectionResult(
  pool: Pool,
  context: TenantContext,
  id: string,
  result: "ok" | "issues",
): Promise<{ id: string; result: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const updated = await client.query<{ id: string; result: string }>(
      `UPDATE urban_inspections SET result = $3
        WHERE tenant_id = $1 AND id = $2 RETURNING id, result`,
      [context.tenantId, id, result],
    );
    const row = updated.rows[0];
    if (!row) throw new NotFoundError("Inspection not found");
    return row;
  });
}

// ─── Enforcement (fiscalização) ──────────────────────────────────────────────

export async function createEnforcementReport(
  pool: Pool,
  context: TenantContext,
  input: CreateEnforcementReportRequest,
): Promise<EnforcementReport> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    if (input.incidentId) {
      const incident = await client.query(
        `SELECT id FROM incidents WHERE tenant_id = $1 AND id = $2`,
        [context.tenantId, input.incidentId],
      );
      if (!incident.rows[0]) throw new NotFoundError("Incident not found");
    }
    const result = await client.query<{
      id: string;
      code: string;
      title: string;
      description: string;
      status: EnforcementReport["status"];
      fine_cents: string | null;
      offender_name: string | null;
      incident_id: string | null;
      created_at: Date;
    }>(
      `INSERT INTO enforcement_reports
         (tenant_id, code, title, description, address, parish, lon, lat, offender_name, fine_cents, incident_id, officer_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id, code, title, description, status, fine_cents, offender_name, incident_id, created_at`,
      [
        context.tenantId,
        code("FIS"),
        input.title,
        input.description,
        input.address ?? null,
        input.parish ?? null,
        input.lon ?? null,
        input.lat ?? null,
        input.offenderName ?? null,
        input.fineCents ?? null,
        input.incidentId ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      title: row.title,
      description: row.description,
      status: row.status,
      fineCents: row.fine_cents === null ? null : Number(row.fine_cents),
      offenderName: row.offender_name,
      incidentId: row.incident_id,
      createdAt: row.created_at.toISOString(),
    };
  });
}

export async function listEnforcementReports(
  pool: Pool,
  context: TenantContext,
): Promise<EnforcementReport[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      title: string;
      description: string;
      status: EnforcementReport["status"];
      fine_cents: string | null;
      offender_name: string | null;
      incident_id: string | null;
      created_at: Date;
    }>(
      `SELECT id, code, title, description, status, fine_cents, offender_name, incident_id, created_at
         FROM enforcement_reports WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      title: row.title,
      description: row.description,
      status: row.status,
      fineCents: row.fine_cents === null ? null : Number(row.fine_cents),
      offenderName: row.offender_name,
      incidentId: row.incident_id,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function transitionEnforcementReport(
  pool: Pool,
  context: TenantContext,
  id: string,
  status: "under_review" | "decided" | "closed",
): Promise<EnforcementReport> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      title: string;
      description: string;
      status: EnforcementReport["status"];
      fine_cents: string | null;
      offender_name: string | null;
      incident_id: string | null;
      created_at: Date;
    }>(
      `UPDATE enforcement_reports SET status = $3, version = version + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, code, title, description, status, fine_cents, offender_name, incident_id, created_at`,
      [context.tenantId, id, status],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Enforcement report not found");
    return {
      id: row.id,
      code: row.code,
      title: row.title,
      description: row.description,
      status: row.status,
      fineCents: row.fine_cents === null ? null : Number(row.fine_cents),
      offenderName: row.offender_name,
      incidentId: row.incident_id,
      createdAt: row.created_at.toISOString(),
    };
  });
}
