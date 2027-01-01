import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  AppointmentBookingCreated,
  AppointmentService,
  BookAppointmentRequest,
  ComplaintCreated,
  CreateAppointmentServiceRequest,
  CreateComplaintRequest,
  CreateCsatRequest,
  CreatePaymentReferenceRequest,
  CreateServiceFormRequest,
  CsatCreated,
  PaymentReference,
  PaymentStatus,
  Representation,
  ServiceForm,
  ServiceFormField,
  ServiceRequestCreated,
  ServiceRequestDraftCreated,
  ServiceRequestMessage,
  ServiceRequestStatus,
  ServiceRequestStatusResult,
  SubmitServiceRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from "@civitas/service-kit";
import {
  enqueueNotificationInClient,
  enqueueWebhookDeliveriesInClient,
} from "./notifications.ts";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
function publicScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}
function trackingCode(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}
function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// ─── Service forms ───────────────────────────────────────────────────────────

const FORM_COLUMNS = `id, service_key, title, version, fields, sla_days, active, created_at`;

interface FormRow {
  id: string;
  service_key: string;
  title: string;
  version: number;
  fields: ServiceFormField[];
  sla_days: number;
  active: boolean;
  created_at: Date;
}

function mapForm(row: FormRow): ServiceForm {
  return {
    id: row.id,
    serviceKey: row.service_key,
    title: row.title,
    version: row.version,
    fields: row.fields,
    slaDays: row.sla_days,
    active: row.active,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createServiceForm(
  pool: Pool,
  context: TenantContext,
  input: CreateServiceFormRequest,
): Promise<ServiceForm> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const max = await client.query<{ max: number }>(
      `SELECT COALESCE(MAX(version), 0)::int AS max FROM service_forms
        WHERE tenant_id = $1 AND service_key = $2`,
      [context.tenantId, input.serviceKey],
    );
    const version = max.rows[0]!.max + 1;
    await client.query(
      `UPDATE service_forms SET active = false
        WHERE tenant_id = $1 AND service_key = $2 AND active`,
      [context.tenantId, input.serviceKey],
    );
    const result = await client.query<FormRow>(
      `INSERT INTO service_forms (tenant_id, service_key, title, version, fields, sla_days, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING ${FORM_COLUMNS}`,
      [
        context.tenantId,
        input.serviceKey,
        input.title,
        version,
        JSON.stringify(input.fields),
        input.slaDays,
        context.userId,
      ],
    );
    return mapForm(result.rows[0]!);
  });
}

export async function listActiveServiceForms(
  pool: Pool,
  tenantId: string,
): Promise<ServiceForm[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<FormRow>(
      `SELECT ${FORM_COLUMNS} FROM service_forms
        WHERE tenant_id = $1 AND active ORDER BY service_key`,
      [tenantId],
    );
    return result.rows.map(mapForm);
  });
}

export async function listServiceForms(
  pool: Pool,
  context: TenantContext,
): Promise<ServiceForm[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<FormRow>(
      `SELECT ${FORM_COLUMNS} FROM service_forms
        WHERE tenant_id = $1 ORDER BY service_key, version DESC LIMIT 500`,
      [context.tenantId],
    );
    return result.rows.map(mapForm);
  });
}

// ─── Answer validation ───────────────────────────────────────────────────────

function validateAnswers(
  fields: ServiceFormField[],
  answers: Record<string, unknown>,
): void {
  for (const field of fields) {
    const value = answers[field.key];
    const present =
      value !== undefined &&
      value !== null &&
      !(typeof value === "string" && value.trim() === "");
    if (field.required && !present) {
      throw new BadRequestError(`Field ${field.key} is required`);
    }
    if (!present) continue;
    if (field.type === "select" && field.options && !field.options.includes(String(value))) {
      throw new BadRequestError(`Field ${field.key} has an invalid option`);
    }
    if (field.type === "number" && (typeof value !== "number" || !Number.isFinite(value))) {
      throw new BadRequestError(`Field ${field.key} must be a number`);
    }
    if (field.type === "date" && (typeof value !== "string" || Number.isNaN(Date.parse(value)))) {
      throw new BadRequestError(`Field ${field.key} must be a date`);
    }
    if (field.type === "checkbox" && typeof value !== "boolean") {
      throw new BadRequestError(`Field ${field.key} must be true or false`);
    }
    if ((field.type === "text" || field.type === "textarea") && typeof value !== "string") {
      throw new BadRequestError(`Field ${field.key} must be text`);
    }
  }
}

// ─── Service requests ────────────────────────────────────────────────────────

const REQUEST_COLUMNS = `id, code, service_key, subject, citizen_name, citizen_email,
  representation, answers, attachment_document_ids, status, is_draft, answer,
  legal_deadline_at, form_version, version, created_at, updated_at`;

interface RequestRow {
  id: string;
  code: string;
  service_key: string;
  subject: string;
  citizen_name: string;
  citizen_email: string;
  representation: Representation | null;
  answers: Record<string, unknown>;
  attachment_document_ids: string[];
  status: ServiceRequestStatus;
  is_draft: boolean;
  answer: string | null;
  legal_deadline_at: Date;
  form_version: number | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapCreated(row: {
  id: string;
  code: string;
  status: ServiceRequestStatus;
  legal_deadline_at: Date;
  created_at: Date;
}): ServiceRequestCreated {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    legalDeadlineAt: row.legal_deadline_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export async function submitServiceRequest(
  pool: Pool,
  tenantId: string,
  input: SubmitServiceRequest,
): Promise<ServiceRequestCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const form = await client.query<FormRow>(
      `SELECT ${FORM_COLUMNS} FROM service_forms
        WHERE tenant_id = $1 AND service_key = $2 AND active
        ORDER BY version DESC LIMIT 1 FOR UPDATE`,
      [tenantId, input.serviceKey],
    );
    const formRow = form.rows[0];
    if (!formRow) throw new NotFoundError("Service form not found");
    validateAnswers(formRow.fields, input.answers);
    const result = await client.query<RequestRow>(
      `INSERT INTO service_requests
         (tenant_id, code, form_id, form_version, service_key, subject, citizen_name,
          citizen_email, representation, answers, attachment_document_ids, legal_deadline_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now() + ($12 || ' days')::interval)
       RETURNING ${REQUEST_COLUMNS}`,
      [
        tenantId,
        trackingCode("REQ"),
        formRow.id,
        formRow.version,
        input.serviceKey,
        input.subject,
        input.citizenName,
        input.citizenEmail,
        input.representation ? JSON.stringify(input.representation) : null,
        JSON.stringify(input.answers),
        JSON.stringify(input.attachmentDocumentIds),
        String(formRow.sla_days),
      ],
    );
    return mapCreated(result.rows[0]!);
  });
}

export async function createServiceRequestDraft(
  pool: Pool,
  tenantId: string,
  input: SubmitServiceRequest,
): Promise<ServiceRequestDraftCreated> {
  const draftToken = randomBytes(18).toString("base64url");
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const form = await client.query<FormRow>(
      `SELECT ${FORM_COLUMNS} FROM service_forms
        WHERE tenant_id = $1 AND service_key = $2 AND active
        ORDER BY version DESC LIMIT 1`,
      [tenantId, input.serviceKey],
    );
    const formRow = form.rows[0];
    if (!formRow) throw new NotFoundError("Service form not found");
    const result = await client.query<RequestRow>(
      `INSERT INTO service_requests
         (tenant_id, code, form_id, form_version, service_key, subject, citizen_name,
          citizen_email, representation, answers, attachment_document_ids,
          is_draft, draft_token_hash, legal_deadline_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12, now() + ($13 || ' days')::interval)
       RETURNING ${REQUEST_COLUMNS}`,
      [
        tenantId,
        trackingCode("REQ"),
        formRow.id,
        formRow.version,
        input.serviceKey,
        input.subject,
        input.citizenName,
        input.citizenEmail,
        input.representation ? JSON.stringify(input.representation) : null,
        JSON.stringify(input.answers),
        JSON.stringify(input.attachmentDocumentIds),
        sha256(draftToken),
        String(formRow.sla_days),
      ],
    );
    return { ...mapCreated(result.rows[0]!), draftToken };
  });
}

export async function updateServiceRequestDraft(
  pool: Pool,
  tenantId: string,
  code: string,
  draftToken: string,
  input: Partial<SubmitServiceRequest>,
): Promise<ServiceRequestCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const found = await client.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS}, draft_token_hash FROM service_requests
        WHERE tenant_id = $1 AND code = $2 AND is_draft
        FOR UPDATE`,
      [tenantId, code],
    );
    const row = found.rows[0] as RequestRow & { draft_token_hash: string | null } | undefined;
    if (!row || row.draft_token_hash !== sha256(draftToken)) {
      throw new NotFoundError("Draft not found");
    }
    if (input.answers) validateAnswersLenient(input.answers);
    const result = await client.query<RequestRow>(
      `UPDATE service_requests
          SET subject = COALESCE($1, subject),
              answers = COALESCE($2::jsonb, answers),
              representation = COALESCE($3::jsonb, representation),
              attachment_document_ids = COALESCE($4::jsonb, attachment_document_ids),
              version = version + 1, updated_at = now()
        WHERE id = $5
        RETURNING ${REQUEST_COLUMNS}`,
      [
        input.subject ?? null,
        input.answers ? JSON.stringify(input.answers) : null,
        input.representation ? JSON.stringify(input.representation) : null,
        input.attachmentDocumentIds
          ? JSON.stringify(input.attachmentDocumentIds)
          : null,
        row.id,
      ],
    );
    return mapCreated(result.rows[0]!);
  });
}

function validateAnswersLenient(answers: Record<string, unknown>): void {
  // Drafts may be incomplete: only bound sizes here; full validation happens
  // on submission.
  if (Object.keys(answers).length > 100) {
    throw new BadRequestError("Too many answers");
  }
}

export async function submitServiceRequestDraft(
  pool: Pool,
  tenantId: string,
  code: string,
  draftToken: string,
): Promise<ServiceRequestCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const found = await client.query<RequestRow & { draft_token_hash: string | null; fields: ServiceFormField[] | null }>(
      `SELECT r.*, r.draft_token_hash, f.fields
         FROM service_requests r LEFT JOIN service_forms f ON f.id = r.form_id
        WHERE r.tenant_id = $1 AND r.code = $2 AND r.is_draft
        FOR UPDATE OF r`,
      [tenantId, code],
    );
    const row = found.rows[0];
    if (!row || row.draft_token_hash !== sha256(draftToken)) {
      throw new NotFoundError("Draft not found");
    }
    if (row.fields) validateAnswers(row.fields, row.answers);
    const result = await client.query<RequestRow>(
      `UPDATE service_requests
          SET is_draft = false, draft_token_hash = NULL, status = 'submitted',
              legal_deadline_at = now() + interval '30 days',
              version = version + 1, updated_at = now()
        WHERE id = $1
        RETURNING ${REQUEST_COLUMNS}`,
      [row.id],
    );
    return mapCreated(result.rows[0]!);
  });
}

interface MessageRow {
  id: string;
  author_kind: "citizen" | "staff";
  body: string;
  deadline_at: Date | null;
  created_at: Date;
}

function mapMessage(row: MessageRow): ServiceRequestMessage {
  return {
    id: row.id,
    authorKind: row.author_kind,
    body: row.body,
    deadlineAt: row.deadline_at ? row.deadline_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export async function getServiceRequestStatus(
  pool: Pool,
  tenantId: string,
  code: string,
  email: string,
): Promise<ServiceRequestStatusResult> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const found = await client.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM service_requests
        WHERE tenant_id = $1 AND code = $2 AND citizen_email = $3 AND NOT is_draft`,
      [tenantId, code, email],
    );
    const row = found.rows[0];
    if (!row) throw new NotFoundError("Request not found");
    const messages = await client.query<MessageRow>(
      `SELECT id, author_kind, body, deadline_at, created_at
         FROM service_request_messages
        WHERE tenant_id = $1 AND request_id = $2
        ORDER BY created_at ASC, id ASC`,
      [tenantId, row.id],
    );
    return {
      code: row.code,
      serviceKey: row.service_key,
      subject: row.subject,
      status: row.status,
      legalDeadlineAt: row.legal_deadline_at.toISOString(),
      answer: row.answer,
      messages: messages.rows.map(mapMessage),
      createdAt: row.created_at.toISOString(),
    };
  });
}

export async function addCitizenMessage(
  pool: Pool,
  tenantId: string,
  code: string,
  email: string,
  body: string,
): Promise<ServiceRequestMessage> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const found = await client.query<{ id: string }>(
      `SELECT id FROM service_requests
        WHERE tenant_id = $1 AND code = $2 AND citizen_email = $3 AND NOT is_draft
        FOR UPDATE`,
      [tenantId, code, email],
    );
    const requestId = found.rows[0]?.id;
    if (!requestId) throw new NotFoundError("Request not found");
    const result = await client.query<MessageRow>(
      `INSERT INTO service_request_messages (tenant_id, request_id, author_kind, body)
       VALUES ($1,$2,'citizen',$3)
       RETURNING id, author_kind, body, deadline_at, created_at`,
      [tenantId, requestId, body],
    );
    return mapMessage(result.rows[0]!);
  });
}

export interface StaffServiceRequest {
  id: string;
  code: string;
  serviceKey: string;
  subject: string;
  citizenName: string;
  citizenEmail: string;
  answers: Record<string, unknown>;
  representation: Representation | null;
  attachmentDocumentIds: string[];
  status: ServiceRequestStatus;
  legalDeadlineAt: string;
  answer: string | null;
  createdAt: string;
}

export async function listServiceRequests(
  pool: Pool,
  context: TenantContext,
): Promise<StaffServiceRequest[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM service_requests
        WHERE tenant_id = $1 AND NOT is_draft
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      serviceKey: row.service_key,
      subject: row.subject,
      citizenName: row.citizen_name,
      citizenEmail: row.citizen_email,
      answers: row.answers,
      representation: row.representation,
      attachmentDocumentIds: row.attachment_document_ids,
      status: row.status,
      legalDeadlineAt: row.legal_deadline_at.toISOString(),
      answer: row.answer,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function transitionServiceRequest(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: {
    status: ServiceRequestStatus;
    answer?: string;
    message?: string;
    deadlineDays?: number;
  },
): Promise<StaffServiceRequest> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const found = await client.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM service_requests
        WHERE tenant_id = $1 AND id = $2 AND NOT is_draft FOR UPDATE`,
      [context.tenantId, id],
    );
    const row = found.rows[0];
    if (!row) throw new NotFoundError("Request not found");
    if (input.message) {
      await client.query(
        `INSERT INTO service_request_messages
           (tenant_id, request_id, author_kind, body, deadline_at, created_by)
         VALUES ($1,$2,'staff',$3,
                 CASE WHEN $4::text IS NULL THEN NULL
                      ELSE now() + ($4::text || ' days')::interval END, $5)`,
        [
          context.tenantId,
          id,
          input.message,
          input.deadlineDays ? String(input.deadlineDays) : null,
          context.userId,
        ],
      );
      await enqueueNotificationInClient(client, context.tenantId, context.userId, {
        channel: "email",
        recipient: row.citizen_email,
        templateKey: "service_request.message",
        locale: "pt-PT",
        payload: {
          code: row.code,
          subject: row.subject,
          message: input.message,
          status: input.status,
        },
      });
    }
    const result = await client.query<RequestRow>(
      `UPDATE service_requests
          SET status = $1, answer = COALESCE($2, answer),
              version = version + 1, updated_at = now()
        WHERE tenant_id = $3 AND id = $4
        RETURNING ${REQUEST_COLUMNS}`,
      [input.status, input.answer ?? null, context.tenantId, id],
    );
    const updated = result.rows[0]!;
    return {
      id: updated.id,
      code: updated.code,
      serviceKey: updated.service_key,
      subject: updated.subject,
      citizenName: updated.citizen_name,
      citizenEmail: updated.citizen_email,
      answers: updated.answers,
      representation: updated.representation,
      attachmentDocumentIds: updated.attachment_document_ids,
      status: updated.status,
      legalDeadlineAt: updated.legal_deadline_at.toISOString(),
      answer: updated.answer,
      createdAt: updated.created_at.toISOString(),
    };
  });
}

// ─── Appointments ────────────────────────────────────────────────────────────

interface AppointmentServiceRow {
  id: string;
  name: string;
  location: string;
  slot_minutes: number;
  active: boolean;
}

function mapAppointmentService(row: AppointmentServiceRow): AppointmentService {
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    slotMinutes: row.slot_minutes,
    active: row.active,
  };
}

export async function createAppointmentService(
  pool: Pool,
  context: TenantContext,
  input: CreateAppointmentServiceRequest,
): Promise<AppointmentService> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<AppointmentServiceRow>(
      `INSERT INTO appointment_services (tenant_id, name, location, slot_minutes, created_by)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, name, location, slot_minutes, active`,
      [context.tenantId, input.name, input.location, input.slotMinutes, context.userId],
    );
    return mapAppointmentService(result.rows[0]!);
  });
}

export async function listAppointmentServices(
  pool: Pool,
  tenantId: string,
): Promise<AppointmentService[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<AppointmentServiceRow>(
      `SELECT id, name, location, slot_minutes, active FROM appointment_services
        WHERE tenant_id = $1 AND active ORDER BY name`,
      [tenantId],
    );
    return result.rows.map(mapAppointmentService);
  });
}

export async function bookAppointment(
  pool: Pool,
  tenantId: string,
  input: BookAppointmentRequest,
): Promise<AppointmentBookingCreated> {
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() <= Date.now()) {
    throw new BadRequestError("Appointment must be in the future");
  }
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const service = await client.query<AppointmentServiceRow>(
      `SELECT id, name, location, slot_minutes, active FROM appointment_services
        WHERE tenant_id = $1 AND id = $2 AND active FOR UPDATE`,
      [tenantId, input.serviceId],
    );
    const row = service.rows[0];
    if (!row) throw new NotFoundError("Appointment service not found");
    const minutes =
      startsAt.getUTCHours() * 60 +
      startsAt.getUTCMinutes() +
      startsAt.getUTCSeconds() / 60;
    if (startsAt.getUTCSeconds() !== 0 || minutes % row.slot_minutes !== 0) {
      throw new BadRequestError(
        `Appointments must start on ${row.slot_minutes}-minute boundaries`,
      );
    }
    const clash = await client.query<{ id: string }>(
      `SELECT id FROM appointment_bookings
        WHERE tenant_id = $1 AND service_id = $2 AND starts_at = $3
          AND status IN ('booked', 'checked_in') LIMIT 1`,
      [tenantId, input.serviceId, startsAt.toISOString()],
    );
    if (clash.rows[0]) throw new ConflictError("Slot already booked");
    const code = trackingCode("MRK");
    const result = await client.query<{
      id: string;
      code: string;
      starts_at: Date;
      status: string;
    }>(
      `INSERT INTO appointment_bookings (tenant_id, code, service_id, citizen_name, citizen_email, starts_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, code, starts_at, status`,
      [tenantId, code, input.serviceId, input.citizenName, input.citizenEmail, startsAt.toISOString()],
    );
    const created = result.rows[0]!;
    return {
      id: created.id,
      code: created.code,
      startsAt: created.starts_at.toISOString(),
      status: created.status,
    };
  });
}

export interface StaffBooking {
  id: string;
  code: string;
  serviceId: string;
  citizenName: string;
  citizenEmail: string;
  startsAt: string;
  status: string;
}

export async function listAppointmentBookings(
  pool: Pool,
  context: TenantContext,
): Promise<StaffBooking[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      service_id: string;
      citizen_name: string;
      citizen_email: string;
      starts_at: Date;
      status: string;
    }>(
      `SELECT id, code, service_id, citizen_name, citizen_email, starts_at, status
         FROM appointment_bookings
        WHERE tenant_id = $1 ORDER BY starts_at ASC, id ASC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      serviceId: row.service_id,
      citizenName: row.citizen_name,
      citizenEmail: row.citizen_email,
      startsAt: row.starts_at.toISOString(),
      status: row.status,
    }));
  });
}

export async function transitionAppointmentBooking(
  pool: Pool,
  context: TenantContext,
  id: string,
  status: "checked_in" | "completed" | "cancelled" | "no_show",
): Promise<StaffBooking> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      service_id: string;
      citizen_name: string;
      citizen_email: string;
      starts_at: Date;
      status: string;
    }>(
      `UPDATE appointment_bookings SET status = $3, version = version + 1
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, code, service_id, citizen_name, citizen_email, starts_at, status`,
      [context.tenantId, id, status],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Booking not found");
    return {
      id: row.id,
      code: row.code,
      serviceId: row.service_id,
      citizenName: row.citizen_name,
      citizenEmail: row.citizen_email,
      startsAt: row.starts_at.toISOString(),
      status: row.status,
    };
  });
}

// ─── Payments ────────────────────────────────────────────────────────────────

// Multibanco-style reference: 8 payload digits + Luhn check digit (9 total).
// shortcut: parity with a real PSP reference layout is confirmed against the
// gateway contract when the PSP is configured; the check digit keeps typos
// detectable meanwhile.
export function mbCheckDigit(payload8: string): string {
  let sum = 0;
  for (let i = 0; i < payload8.length; i += 1) {
    let digit = Number(payload8[payload8.length - 1 - i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return String((10 - (sum % 10)) % 10);
}

export function isValidMbReference(reference: string): boolean {
  if (!/^\d{9}$/.test(reference)) return false;
  return mbCheckDigit(reference.slice(0, 8)) === reference[8];
}

interface PaymentRow {
  id: string;
  entity: string;
  reference: string;
  description: string;
  amount_cents: string;
  status: PaymentStatus;
  citizen_email: string | null;
  service_request_id: string | null;
  paid_at: Date | null;
  created_at: Date;
}

function mapPayment(row: PaymentRow): PaymentReference {
  return {
    id: row.id,
    entity: row.entity,
    reference: row.reference,
    description: row.description,
    amountCents: Number(row.amount_cents),
    status: row.status,
    citizenEmail: row.citizen_email,
    serviceRequestId: row.service_request_id,
    paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

const PAYMENT_COLUMNS = `id, entity, reference, description, amount_cents, status,
  citizen_email, service_request_id, paid_at, created_at`;

export async function createPaymentReference(
  pool: Pool,
  context: TenantContext,
  input: CreatePaymentReferenceRequest,
  entity: string,
): Promise<PaymentReference> {
  if (!entity) {
    throw new ServiceUnavailableError(
      "Payments require PAYMENTS_MB_ENTITY on this deployment",
    );
  }
  return withTenantTransaction(pool, scope(context), async (client) => {
    if (input.serviceRequestId) {
      const found = await client.query(
        `SELECT id FROM service_requests WHERE tenant_id = $1 AND id = $2`,
        [context.tenantId, input.serviceRequestId],
      );
      if (!found.rows[0]) throw new NotFoundError("Service request not found");
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const payload = String(randomBytes(4).readUInt32BE(0) % 100_000_000).padStart(8, "0");
      const reference = `${payload}${mbCheckDigit(payload)}`;
      try {
        const result = await client.query<PaymentRow>(
          `INSERT INTO payment_references
             (tenant_id, entity, reference, description, amount_cents, citizen_email, service_request_id, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           RETURNING ${PAYMENT_COLUMNS}`,
          [
            context.tenantId,
            entity,
            reference,
            input.description,
            input.amountCents,
            input.citizenEmail ?? null,
            input.serviceRequestId ?? null,
            context.userId,
          ],
        );
        return mapPayment(result.rows[0]!);
      } catch (error) {
        if ((error as { code?: string }).code !== "23505" || attempt === 4) throw error;
      }
    }
    throw new ConflictError("Could not generate a unique reference");
  });
}

export async function getPaymentByReference(
  pool: Pool,
  tenantId: string,
  reference: string,
): Promise<PaymentReference> {
  if (!isValidMbReference(reference)) throw new NotFoundError("Reference not found");
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<PaymentRow>(
      `SELECT ${PAYMENT_COLUMNS} FROM payment_references
        WHERE tenant_id = $1 AND reference = $2 LIMIT 1`,
      [tenantId, reference],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Reference not found");
    return mapPayment(row);
  });
}

export async function markPaymentByEntityReference(
  pool: Pool,
  tenantId: string,
  entity: string,
  reference: string,
  status: "paid" | "failed",
): Promise<PaymentReference> {
  // The tenant comes from the HMAC-signed callback payload (verified by the
  // route), never from an unsigned claim.
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<PaymentRow>(
      `UPDATE payment_references
          SET status = $4, paid_at = CASE WHEN $4 = 'paid' THEN now() ELSE paid_at END
        WHERE tenant_id = $1 AND entity = $2 AND reference = $3
        RETURNING ${PAYMENT_COLUMNS}`,
      [tenantId, entity, reference, status],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Reference not found");
    if (status === "paid") {
      await enqueueWebhookDeliveriesInClient(
        client,
        tenantId,
        SYSTEM_ACTOR_ID,
        "payment.paid",
        {
          reference: row.reference,
          entity: row.entity,
          amountCents: Number(row.amount_cents),
          status: row.status,
        },
      );
    }
    return mapPayment(row);
  });
}

// ─── Complaints ──────────────────────────────────────────────────────────────

export async function createComplaint(
  pool: Pool,
  tenantId: string,
  input: CreateComplaintRequest,
): Promise<ComplaintCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      status: string;
      sla_deadline_at: Date;
    }>(
      `INSERT INTO citizen_complaints
         (tenant_id, code, kind, subject, body, organizational_unit, citizen_name, citizen_email)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, code, status, sla_deadline_at`,
      [
        tenantId,
        trackingCode("REC"),
        input.kind,
        input.subject,
        input.body,
        input.organizationalUnit,
        input.citizenName ?? null,
        input.citizenEmail ?? null,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      slaDeadlineAt: row.sla_deadline_at.toISOString(),
    };
  });
}

export interface StaffComplaint {
  id: string;
  code: string;
  kind: string;
  subject: string;
  body: string;
  organizationalUnit: string;
  citizenName: string | null;
  citizenEmail: string | null;
  status: string;
  answer: string | null;
  slaDeadlineAt: string;
  createdAt: string;
}

export async function listComplaints(
  pool: Pool,
  context: TenantContext,
): Promise<StaffComplaint[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      kind: string;
      subject: string;
      body: string;
      organizational_unit: string;
      citizen_name: string | null;
      citizen_email: string | null;
      status: string;
      answer: string | null;
      sla_deadline_at: Date;
      created_at: Date;
    }>(
      `SELECT id, code, kind, subject, body, organizational_unit, citizen_name,
              citizen_email, status, answer, sla_deadline_at, created_at
         FROM citizen_complaints
        WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      kind: row.kind,
      subject: row.subject,
      body: row.body,
      organizationalUnit: row.organizational_unit,
      citizenName: row.citizen_name,
      citizenEmail: row.citizen_email,
      status: row.status,
      answer: row.answer,
      slaDeadlineAt: row.sla_deadline_at.toISOString(),
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function respondComplaint(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { status: "in_review" | "answered" | "concluded"; answer?: string },
): Promise<StaffComplaint> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      kind: string;
      subject: string;
      body: string;
      organizational_unit: string;
      citizen_name: string | null;
      citizen_email: string | null;
      status: string;
      answer: string | null;
      sla_deadline_at: Date;
      created_at: Date;
    }>(
      `UPDATE citizen_complaints
          SET status = $3, answer = COALESCE($4, answer),
              version = version + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, code, kind, subject, body, organizational_unit, citizen_name,
                  citizen_email, status, answer, sla_deadline_at, created_at`,
      [context.tenantId, id, input.status, input.answer ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Complaint not found");
    if (row.citizen_email && input.answer) {
      await enqueueNotificationInClient(client, context.tenantId, context.userId, {
        channel: "email",
        recipient: row.citizen_email,
        templateKey: "complaint.answered",
        locale: "pt-PT",
        payload: { code: row.code, subject: row.subject, answer: input.answer },
      });
    }
    return {
      id: row.id,
      code: row.code,
      kind: row.kind,
      subject: row.subject,
      body: row.body,
      organizationalUnit: row.organizational_unit,
      citizenName: row.citizen_name,
      citizenEmail: row.citizen_email,
      status: row.status,
      answer: row.answer,
      slaDeadlineAt: row.sla_deadline_at.toISOString(),
      createdAt: row.created_at.toISOString(),
    };
  });
}

export interface ComplaintMetrics {
  byStatus: Record<string, number>;
  byKind: Record<string, number>;
  byUnit: Record<string, number>;
  total: number;
}

export async function getComplaintMetrics(
  pool: Pool,
  context: TenantContext,
): Promise<ComplaintMetrics> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const rows = await client.query<{ status: string; kind: string; organizational_unit: string }>(
      `SELECT status, kind, organizational_unit FROM citizen_complaints WHERE tenant_id = $1`,
      [context.tenantId],
    );
    const metrics: ComplaintMetrics = {
      byStatus: {},
      byKind: {},
      byUnit: {},
      total: rows.rows.length,
    };
    for (const row of rows.rows) {
      metrics.byStatus[row.status] = (metrics.byStatus[row.status] ?? 0) + 1;
      metrics.byKind[row.kind] = (metrics.byKind[row.kind] ?? 0) + 1;
      metrics.byUnit[row.organizational_unit] =
        (metrics.byUnit[row.organizational_unit] ?? 0) + 1;
    }
    return metrics;
  });
}

// ─── CSAT ────────────────────────────────────────────────────────────────────

export async function createCsat(
  pool: Pool,
  tenantId: string,
  input: CreateCsatRequest,
): Promise<CsatCreated> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    let subjectId: string | null = null;
    if (input.subjectType === "incident") {
      const found = await client.query<{ id: string }>(
        `SELECT id FROM incidents WHERE tenant_id = $1 AND tracking_code = $2`,
        [tenantId, input.subjectCode],
      );
      subjectId = found.rows[0]?.id ?? null;
    } else {
      const found = await client.query<{ id: string }>(
        `SELECT id FROM service_requests
          WHERE tenant_id = $1 AND code = $2 AND NOT is_draft`,
        [tenantId, input.subjectCode],
      );
      subjectId = found.rows[0]?.id ?? null;
    }
    if (!subjectId) throw new NotFoundError("Subject not found");
    const result = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO csat_responses (tenant_id, subject_type, subject_id, score, comment)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, created_at`,
      [tenantId, input.subjectType, subjectId, input.score, input.comment ?? null],
    );
    const row = result.rows[0]!;
    return { id: row.id, createdAt: row.created_at.toISOString() };
  });
}

export interface CsatMetrics {
  total: number;
  averageScore: number | null;
  byType: Record<string, { count: number; averageScore: number | null }>;
}

export async function getCsatMetrics(
  pool: Pool,
  context: TenantContext,
): Promise<CsatMetrics> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      subject_type: string;
      score: number;
      count: string;
      avg: string | null;
    }>(
      `SELECT subject_type, 0 AS score, COUNT(*)::text AS count, AVG(score)::text AS avg
         FROM csat_responses WHERE tenant_id = $1 GROUP BY subject_type`,
      [context.tenantId],
    );
    const byType: CsatMetrics["byType"] = {};
    let total = 0;
    let weighted = 0;
    for (const row of result.rows) {
      const count = Number(row.count);
      const avg = row.avg === null ? null : Number(row.avg);
      byType[row.subject_type] = { count, averageScore: avg };
      total += count;
      if (avg !== null) weighted += avg * count;
    }
    return {
      total,
      averageScore: total === 0 ? null : weighted / total,
      byType,
    };
  });
}

// ─── Open311 status lookup ───────────────────────────────────────────────────

export interface Open311RequestInfo {
  serviceRequestId: string;
  status: "open" | "closed";
  statusNotes: string | null;
  requestedAt: string;
  updatedAt: string;
  email: string | null;
}

export async function getOpen311Request(
  pool: Pool,
  tenantId: string,
  trackingCode: string,
): Promise<Open311RequestInfo> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      tracking_code: string;
      status: string;
      description: string | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT tracking_code, status, description, created_at, updated_at
         FROM incidents
        WHERE tenant_id = $1 AND tracking_code = $2
        ORDER BY created_at DESC LIMIT 1`,
      [tenantId, trackingCode],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Request not found");
    return {
      serviceRequestId: row.tracking_code,
      status: row.status === "resolved" ? "closed" : "open",
      statusNotes: row.description,
      requestedAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      email: null,
    };
  });
}
