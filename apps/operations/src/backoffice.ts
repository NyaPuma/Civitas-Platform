import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  AiTriageSuggestionRequest,
  Asset,
  CreateAiSystemRequest,
  CreateAnnouncementRequest,
  CreateAssetRequest,
  CreateDispatchRequest,
  CreateFuelLogRequest,
  CreateInvoiceRequest,
  CreateLeaveRequestRequest,
  CreateManagedContractRequest,
  CreateMaintenancePlanRequest,
  CreateSafetyReportRequest,
  CreateVehicleRequest,
  CreateVehicleReservationRequest,
  Dispatch,
  Invoice,
  ManagedContract,
  RecordAssetInspectionRequest,
  Vehicle,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from "@civitas/service-kit";
import { mbCheckDigit } from "./servico.ts";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
const dateStr = (d: Date) => d.toISOString().slice(0, 10);
function code(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

// ─── Assets ──────────────────────────────────────────────────────────────────

export async function createAsset(
  pool: Pool,
  context: TenantContext,
  input: CreateAssetRequest,
): Promise<Asset> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<{
        id: string;
        code: string;
        name: string;
        kind: string;
        location: string | null;
        status: Asset["status"];
        acquired_on: Date | null;
      }>(
        `INSERT INTO assets (tenant_id, code, name, kind, location, acquired_on, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, code, name, kind, location, status, acquired_on`,
        [
          context.tenantId,
          input.code,
          input.name,
          input.kind,
          input.location ?? null,
          input.acquiredOn ?? null,
          input.notes ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0]!;
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        kind: row.kind,
        location: row.location,
        status: row.status,
        acquiredOn: row.acquired_on ? dateStr(row.acquired_on) : null,
      };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictError("An asset with this code already exists");
      }
      throw error;
    }
  });
}

export async function listAssets(pool: Pool, context: TenantContext): Promise<Asset[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      code: string;
      name: string;
      kind: string;
      location: string | null;
      status: Asset["status"];
      acquired_on: Date | null;
    }>(
      `SELECT id, code, name, kind, location, status, acquired_on
         FROM assets WHERE tenant_id = $1 ORDER BY code`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      kind: row.kind,
      location: row.location,
      status: row.status,
      acquiredOn: row.acquired_on ? dateStr(row.acquired_on) : null,
    }));
  });
}

export async function createMaintenancePlan(
  pool: Pool,
  context: TenantContext,
  input: CreateMaintenancePlanRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const asset = await client.query(
      `SELECT id FROM assets WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, input.assetId],
    );
    if (!asset.rows[0]) throw new NotFoundError("Asset not found");
    const result = await client.query<{ id: string }>(
      `INSERT INTO maintenance_plans (tenant_id, asset_id, name, interval_months, next_due_on, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [
        context.tenantId,
        input.assetId,
        input.name,
        input.intervalMonths,
        input.nextDueOn,
        context.userId,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export async function recordAssetInspection(
  pool: Pool,
  context: TenantContext,
  input: RecordAssetInspectionRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const asset = await client.query(
      `SELECT id FROM assets WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, input.assetId],
    );
    if (!asset.rows[0]) throw new NotFoundError("Asset not found");
    const result = await client.query<{ id: string }>(
      `INSERT INTO asset_inspections (tenant_id, asset_id, performed_on, result, notes, inspector_id)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [
        context.tenantId,
        input.assetId,
        input.performedOn,
        input.result,
        input.notes ?? null,
        context.userId,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export interface MaintenanceDueItem {
  planId: string;
  assetCode: string;
  assetName: string;
  planName: string;
  nextDueOn: string;
  overdue: boolean;
}

export async function listMaintenanceDue(
  pool: Pool,
  context: TenantContext,
  withinDays = 30,
): Promise<MaintenanceDueItem[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      plan_id: string;
      asset_code: string;
      asset_name: string;
      plan_name: string;
      next_due_on: Date;
    }>(
      `SELECT p.id AS plan_id, a.code AS asset_code, a.name AS asset_name,
              p.name AS plan_name, p.next_due_on
         FROM maintenance_plans p
         JOIN assets a ON a.id = p.asset_id AND a.tenant_id = p.tenant_id
        WHERE p.tenant_id = $1 AND p.active
          AND p.next_due_on <= CURRENT_DATE + ($2 || ' days')::interval
        ORDER BY p.next_due_on ASC LIMIT 200`,
      [context.tenantId, String(withinDays)],
    );
    const today = new Date().toISOString().slice(0, 10);
    return result.rows.map((row) => ({
      planId: row.plan_id,
      assetCode: row.asset_code,
      assetName: row.asset_name,
      planName: row.plan_name,
      nextDueOn: dateStr(row.next_due_on),
      overdue: dateStr(row.next_due_on) < today,
    }));
  });
}

// ─── Fleet ───────────────────────────────────────────────────────────────────

export async function createVehicle(
  pool: Pool,
  context: TenantContext,
  input: CreateVehicleRequest,
): Promise<Vehicle> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<{
        id: string;
        plate: string;
        label: string;
        insurance_expires_on: Date | null;
        inspection_expires_on: Date | null;
        next_service_on: Date | null;
        active: boolean;
      }>(
        `INSERT INTO vehicles
           (tenant_id, plate, label, insurance_expires_on, inspection_expires_on, next_service_on, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id, plate, label, insurance_expires_on, inspection_expires_on, next_service_on, active`,
        [
          context.tenantId,
          input.plate,
          input.label,
          input.insuranceExpiresOn ?? null,
          input.inspectionExpiresOn ?? null,
          input.nextServiceOn ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0]!;
      return {
        id: row.id,
        plate: row.plate,
        label: row.label,
        insuranceExpiresOn: row.insurance_expires_on ? dateStr(row.insurance_expires_on) : null,
        inspectionExpiresOn: row.inspection_expires_on ? dateStr(row.inspection_expires_on) : null,
        nextServiceOn: row.next_service_on ? dateStr(row.next_service_on) : null,
        active: row.active,
      };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictError("A vehicle with this plate already exists");
      }
      throw error;
    }
  });
}

export async function listVehicles(pool: Pool, context: TenantContext): Promise<Vehicle[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      plate: string;
      label: string;
      insurance_expires_on: Date | null;
      inspection_expires_on: Date | null;
      next_service_on: Date | null;
      active: boolean;
    }>(
      `SELECT id, plate, label, insurance_expires_on, inspection_expires_on, next_service_on, active
         FROM vehicles WHERE tenant_id = $1 ORDER BY plate`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      plate: row.plate,
      label: row.label,
      insuranceExpiresOn: row.insurance_expires_on ? dateStr(row.insurance_expires_on) : null,
      inspectionExpiresOn: row.inspection_expires_on ? dateStr(row.inspection_expires_on) : null,
      nextServiceOn: row.next_service_on ? dateStr(row.next_service_on) : null,
      active: row.active,
    }));
  });
}

export async function createFuelLog(
  pool: Pool,
  context: TenantContext,
  input: CreateFuelLogRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const vehicle = await client.query(
      `SELECT id FROM vehicles WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, input.vehicleId],
    );
    if (!vehicle.rows[0]) throw new NotFoundError("Vehicle not found");
    const result = await client.query<{ id: string }>(
      `INSERT INTO fuel_logs (tenant_id, vehicle_id, litres, cost_cents, odometer_km, logged_on, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        context.tenantId,
        input.vehicleId,
        input.litres,
        input.costCents,
        input.odometerKm,
        input.loggedOn ?? new Date().toISOString().slice(0, 10),
        context.userId,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export async function createVehicleReservation(
  pool: Pool,
  context: TenantContext,
  input: CreateVehicleReservationRequest,
): Promise<{ id: string }> {
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (!(endsAt > startsAt)) throw new BadRequestError("endsAt must be after startsAt");
  return withTenantTransaction(pool, scope(context), async (client) => {
    const vehicle = await client.query(
      `SELECT id FROM vehicles WHERE tenant_id = $1 AND id = $2 AND active`,
      [context.tenantId, input.vehicleId],
    );
    if (!vehicle.rows[0]) throw new NotFoundError("Vehicle not found");
    const clash = await client.query<{ id: string }>(
      `SELECT id FROM vehicle_reservations
        WHERE tenant_id = $1 AND vehicle_id = $2 AND status = 'booked'
          AND starts_at < $4 AND ends_at > $3 LIMIT 1`,
      [context.tenantId, input.vehicleId, startsAt.toISOString(), endsAt.toISOString()],
    );
    if (clash.rows[0]) throw new ConflictError("Vehicle already reserved for that period");
    const result = await client.query<{ id: string }>(
      `INSERT INTO vehicle_reservations (tenant_id, vehicle_id, reserved_by, starts_at, ends_at, purpose)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [
        context.tenantId,
        input.vehicleId,
        context.userId,
        startsAt.toISOString(),
        endsAt.toISOString(),
        input.purpose,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export interface VehicleExpiryItem {
  vehicleId: string;
  plate: string;
  insuranceExpiresOn: string | null;
  inspectionExpiresOn: string | null;
  nextServiceOn: string | null;
}

export async function listVehicleExpiries(
  pool: Pool,
  context: TenantContext,
  withinDays = 30,
): Promise<VehicleExpiryItem[]> {
  const vehicles = await listVehicles(pool, context);
  const limit = new Date(Date.now() + withinDays * 86400000).toISOString().slice(0, 10);
  return vehicles
    .filter(
      (v) =>
        (v.insuranceExpiresOn !== null && v.insuranceExpiresOn <= limit) ||
        (v.inspectionExpiresOn !== null && v.inspectionExpiresOn <= limit) ||
        (v.nextServiceOn !== null && v.nextServiceOn <= limit),
    )
    .map((v) => ({
      vehicleId: v.id,
      plate: v.plate,
      insuranceExpiresOn: v.insuranceExpiresOn,
      inspectionExpiresOn: v.inspectionExpiresOn,
      nextServiceOn: v.nextServiceOn,
    }));
}

// ─── Dispatches ──────────────────────────────────────────────────────────────

function dispatchHash(title: string, body: string, signedBy: string, signedAtIso: string): string {
  return createHash("sha256").update(`${title}\n${body}\n${signedBy}\n${signedAtIso}`).digest("hex");
}

interface DispatchRow {
  id: string;
  title: string;
  body: string;
  document_id: string | null;
  status: Dispatch["status"];
  signature_hash: string | null;
  signed_at: Date | null;
  signed_by: string | null;
  created_at: Date;
}

function mapDispatch(row: DispatchRow): Dispatch {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    documentId: row.document_id,
    status: row.status,
    signatureHash: row.signature_hash,
    signedAt: row.signed_at ? row.signed_at.toISOString() : null,
    signedBy: row.signed_by,
    createdAt: row.created_at.toISOString(),
  };
}

const DISPATCH_COLUMNS = `id, title, body, document_id, status, signature_hash, signed_at, signed_by, created_at`;

export async function createDispatch(
  pool: Pool,
  context: TenantContext,
  input: CreateDispatchRequest,
): Promise<Dispatch> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<DispatchRow>(
      `INSERT INTO internal_dispatches (tenant_id, title, body, document_id, created_by)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING ${DISPATCH_COLUMNS}`,
      [context.tenantId, input.title, input.body, input.documentId ?? null, context.userId],
    );
    return mapDispatch(result.rows[0]!);
  });
}

export async function listDispatches(pool: Pool, context: TenantContext): Promise<Dispatch[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<DispatchRow>(
      `SELECT ${DISPATCH_COLUMNS} FROM internal_dispatches
        WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map(mapDispatch);
  });
}

// Internal hash seal with server timestamp. Qualified eIDAS signature needs a
// trust service configured by the operator; see roadmap Domínio 9.
export async function signDispatch(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<Dispatch> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const found = await client.query<DispatchRow>(
      `SELECT ${DISPATCH_COLUMNS} FROM internal_dispatches
        WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [context.tenantId, id],
    );
    const row = found.rows[0];
    if (!row) throw new NotFoundError("Dispatch not found");
    if (row.status !== "draft") throw new ConflictError("Dispatch already signed");
    const signedAt = new Date();
    const hash = dispatchHash(row.title, row.body, context.userId, signedAt.toISOString());
    const result = await client.query<DispatchRow>(
      `UPDATE internal_dispatches
          SET status = 'signed', signature_hash = $3, signed_at = $4, signed_by = $5,
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING ${DISPATCH_COLUMNS}`,
      [context.tenantId, id, hash, signedAt.toISOString(), context.userId],
    );
    return mapDispatch(result.rows[0]!);
  });
}

export async function verifyDispatch(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<{ valid: boolean; dispatch: Dispatch }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<DispatchRow>(
      `SELECT ${DISPATCH_COLUMNS} FROM internal_dispatches
        WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, id],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Dispatch not found");
    const dispatch = mapDispatch(row);
    const valid =
      row.status === "signed" &&
      row.signature_hash !== null &&
      row.signed_by !== null &&
      row.signed_at !== null &&
      dispatchHash(row.title, row.body, row.signed_by, row.signed_at.toISOString()) ===
        row.signature_hash;
    return { valid, dispatch };
  });
}

// ─── Treasury ────────────────────────────────────────────────────────────────

function newMbReference(): string {
  const payload = String(randomBytes(4).readUInt32BE(0) % 100_000_000).padStart(8, "0");
  return `${payload}${mbCheckDigit(payload)}`;
}

export async function createInvoice(
  pool: Pool,
  context: TenantContext,
  input: CreateInvoiceRequest,
  entity: string,
): Promise<Invoice> {
  if (!entity) {
    throw new ServiceUnavailableError("Payments require PAYMENTS_MB_ENTITY on this deployment");
  }
  const invoiceCode = code("FAT");
  return withTenantTransaction(pool, scope(context), async (client) => {
    const invoice = await client.query<{ id: string }>(
      `INSERT INTO treasury_invoices (tenant_id, code, description, amount_cents, due_on, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [context.tenantId, invoiceCode, input.description, input.amountCents, input.dueOn, context.userId],
    );
    const invoiceId = invoice.rows[0]!.id;
    const base = Math.floor(input.amountCents / input.instalments);
    const instalments: Invoice["instalments"] = [];
    for (let seq = 1; seq <= input.instalments; seq += 1) {
      const amount = seq === input.instalments ? input.amountCents - base * (input.instalments - 1) : base;
      if (amount <= 0) throw new BadRequestError("Instalment amount must be positive");
      const reference = newMbReference();
      const payment = await client.query<{ id: string }>(
        `INSERT INTO payment_references
           (tenant_id, entity, reference, description, amount_cents, citizen_email, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          context.tenantId,
          entity,
          reference,
          `${input.description} (${invoiceCode} ${seq}/${input.instalments})`,
          amount,
          input.citizenEmail ?? null,
          context.userId,
        ],
      );
      const due = new Date(`${input.dueOn}T00:00:00.000Z`);
      if (seq > 1) due.setMonth(due.getMonth() + seq - 1);
      const dueOn = dateStr(due);
      await client.query(
        `INSERT INTO treasury_instalments (tenant_id, invoice_id, seq, amount_cents, due_on, payment_reference_id)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [context.tenantId, invoiceId, seq, amount, dueOn, payment.rows[0]!.id],
      );
      instalments.push({ seq, amountCents: amount, dueOn, paid: false, reference });
    }
    return {
      id: invoiceId,
      code: invoiceCode,
      description: input.description,
      amountCents: input.amountCents,
      dueOn: input.dueOn,
      status: "issued",
      instalments,
    };
  });
}

export async function listInvoices(pool: Pool, context: TenantContext): Promise<Invoice[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const invoices = await client.query<{
      id: string;
      code: string;
      description: string;
      amount_cents: string;
      due_on: Date;
      cancelled: boolean;
    }>(
      `SELECT id, code, description, amount_cents, due_on, cancelled
         FROM treasury_invoices WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    const result: Invoice[] = [];
    for (const invoice of invoices.rows) {
      const parts = await client.query<{
        seq: number;
        amount_cents: string;
        due_on: Date;
        reference: string | null;
        payment_status: string | null;
      }>(
        `SELECT t.seq, t.amount_cents, t.due_on, p.reference, p.status AS payment_status
           FROM treasury_instalments t
           LEFT JOIN payment_references p ON p.id = t.payment_reference_id
          WHERE t.tenant_id = $1 AND t.invoice_id = $2 ORDER BY t.seq`,
        [context.tenantId, invoice.id],
      );
      const instalments = parts.rows.map((row) => ({
        seq: row.seq,
        amountCents: Number(row.amount_cents),
        dueOn: dateStr(row.due_on),
        paid: row.payment_status === "paid",
        reference: row.reference,
      }));
      const paidCount = instalments.filter((i) => i.paid).length;
      const today = new Date().toISOString().slice(0, 10);
      const status = invoice.cancelled
        ? ("cancelled" as const)
        : paidCount === instalments.length && instalments.length > 0
          ? ("paid" as const)
          : paidCount > 0
            ? ("partially_paid" as const)
            : instalments.some((i) => !i.paid && i.dueOn < today)
              ? ("overdue" as const)
              : ("issued" as const);
      result.push({
        id: invoice.id,
        code: invoice.code,
        description: invoice.description,
        amountCents: Number(invoice.amount_cents),
        dueOn: dateStr(invoice.due_on),
        status,
        instalments,
      });
    }
    return result;
  });
}

// ─── Managed contracts ───────────────────────────────────────────────────────

export async function createManagedContract(
  pool: Pool,
  context: TenantContext,
  input: CreateManagedContractRequest,
): Promise<ManagedContract> {
  if (input.endsOn < input.startsOn) throw new BadRequestError("endsOn must be on or after startsOn");
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      supplier: string;
      amount_cents: string;
      starts_on: Date;
      ends_on: Date;
      guarantee_cents: string;
      manager_name: string;
      renewal_alert_days: number;
    }>(
      `INSERT INTO managed_contracts
         (tenant_id, title, supplier, amount_cents, starts_on, ends_on, guarantee_cents, manager_name, renewal_alert_days, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, title, supplier, amount_cents, starts_on, ends_on, guarantee_cents, manager_name, renewal_alert_days`,
      [
        context.tenantId,
        input.title,
        input.supplier,
        input.amountCents,
        input.startsOn,
        input.endsOn,
        input.guaranteeCents ?? 0,
        input.managerName,
        input.renewalAlertDays,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      title: row.title,
      supplier: row.supplier,
      amountCents: Number(row.amount_cents),
      startsOn: dateStr(row.starts_on),
      endsOn: dateStr(row.ends_on),
      guaranteeCents: Number(row.guarantee_cents),
      managerName: row.manager_name,
      renewalAlertDays: row.renewal_alert_days,
    };
  });
}

export async function listManagedContracts(
  pool: Pool,
  context: TenantContext,
): Promise<ManagedContract[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      supplier: string;
      amount_cents: string;
      starts_on: Date;
      ends_on: Date;
      guarantee_cents: string;
      manager_name: string;
      renewal_alert_days: number;
    }>(
      `SELECT id, title, supplier, amount_cents, starts_on, ends_on, guarantee_cents, manager_name, renewal_alert_days
         FROM managed_contracts WHERE tenant_id = $1 ORDER BY ends_on ASC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      supplier: row.supplier,
      amountCents: Number(row.amount_cents),
      startsOn: dateStr(row.starts_on),
      endsOn: dateStr(row.ends_on),
      guaranteeCents: Number(row.guarantee_cents),
      managerName: row.manager_name,
      renewalAlertDays: row.renewal_alert_days,
    }));
  });
}

export async function listContractsExpiringSoon(
  pool: Pool,
  context: TenantContext,
): Promise<ManagedContract[]> {
  const all = await listManagedContracts(pool, context);
  const ok = (c: ManagedContract) => {
    const days = Math.ceil((new Date(`${c.endsOn}T00:00:00Z`).getTime() - Date.now()) / 86400000);
    return days <= c.renewalAlertDays;
  };
  return all.filter(ok);
}

// ─── Employee portal ─────────────────────────────────────────────────────────

export async function createLeaveRequest(
  pool: Pool,
  context: TenantContext,
  input: CreateLeaveRequestRequest,
): Promise<{ id: string; status: string }> {
  if (input.endsOn < input.startsOn) throw new BadRequestError("endsOn must be on or after startsOn");
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; status: string }>(
      `INSERT INTO employee_leave_requests (tenant_id, requester_id, kind, starts_on, ends_on, notes)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, status`,
      [
        context.tenantId,
        context.userId,
        input.kind,
        input.startsOn,
        input.endsOn,
        input.notes ?? null,
      ],
    );
    return result.rows[0]!;
  });
}

export interface StaffLeaveRequest {
  id: string;
  requesterId: string;
  kind: string;
  startsOn: string;
  endsOn: string;
  status: string;
  notes: string | null;
  decisionNote: string | null;
}

export async function listMyLeaveRequests(
  pool: Pool,
  context: TenantContext,
): Promise<StaffLeaveRequest[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      requester_id: string;
      kind: string;
      starts_on: Date;
      ends_on: Date;
      status: string;
      notes: string | null;
      decision_note: string | null;
    }>(
      `SELECT id, requester_id, kind, starts_on, ends_on, status, notes, decision_note
         FROM employee_leave_requests
        WHERE tenant_id = $1 AND requester_id = $2
        ORDER BY created_at DESC LIMIT 100`,
      [context.tenantId, context.userId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      requesterId: row.requester_id,
      kind: row.kind,
      startsOn: dateStr(row.starts_on),
      endsOn: dateStr(row.ends_on),
      status: row.status,
      notes: row.notes,
      decisionNote: row.decision_note,
    }));
  });
}

export async function listLeaveRequests(
  pool: Pool,
  context: TenantContext,
): Promise<StaffLeaveRequest[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      requester_id: string;
      kind: string;
      starts_on: Date;
      ends_on: Date;
      status: string;
      notes: string | null;
      decision_note: string | null;
    }>(
      `SELECT id, requester_id, kind, starts_on, ends_on, status, notes, decision_note
         FROM employee_leave_requests
        WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      requesterId: row.requester_id,
      kind: row.kind,
      startsOn: dateStr(row.starts_on),
      endsOn: dateStr(row.ends_on),
      status: row.status,
      notes: row.notes,
      decisionNote: row.decision_note,
    }));
  });
}

export async function decideLeaveRequest(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { status: "approved" | "rejected"; decisionNote?: string },
): Promise<{ id: string; status: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; status: string }>(
      `UPDATE employee_leave_requests
          SET status = $3, decided_by = $4, decision_note = $5,
              version = version + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, status`,
      [context.tenantId, id, input.status, context.userId, input.decisionNote ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Leave request not found");
    return row;
  });
}

export async function createAnnouncement(
  pool: Pool,
  context: TenantContext,
  input: CreateAnnouncementRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO staff_announcements (tenant_id, title, body, pinned, published_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [context.tenantId, input.title, input.body, input.pinned, context.userId],
    );
    return { id: result.rows[0]!.id };
  });
}

export async function listAnnouncements(
  pool: Pool,
  context: TenantContext,
): Promise<{ id: string; title: string; body: string; pinned: boolean; createdAt: string }[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      title: string;
      body: string;
      pinned: boolean;
      created_at: Date;
    }>(
      `SELECT id, title, body, pinned, created_at FROM staff_announcements
        WHERE tenant_id = $1 ORDER BY pinned DESC, created_at DESC LIMIT 100`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      pinned: row.pinned,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function createSafetyReport(
  pool: Pool,
  context: TenantContext,
  input: CreateSafetyReportRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO safety_reports (tenant_id, reporter_id, title, description, location)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [context.tenantId, context.userId, input.title, input.description, input.location ?? null],
    );
    return { id: result.rows[0]!.id };
  });
}

// ─── Stock alerts, work-order costs, BI ──────────────────────────────────────

export interface StockAlert {
  itemId: string;
  name: string;
  quantity: number;
  reorderThreshold: number;
  expiresOn: string | null;
  reason: "below_reorder" | "expiring";
}

export async function listStockAlerts(
  pool: Pool,
  context: TenantContext,
): Promise<StockAlert[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      quantity: number;
      reorder_threshold: number;
      expires_on: Date | null;
    }>(
      `SELECT id, name, quantity, reorder_threshold, expires_on
         FROM stock_items
        WHERE tenant_id = $1
          AND (quantity <= reorder_threshold
               OR (expires_on IS NOT NULL AND expires_on <= CURRENT_DATE + interval '30 days'))
        ORDER BY name LIMIT 200`,
      [context.tenantId],
    );
    const soon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    return result.rows.map((row) => ({
      itemId: row.id,
      name: row.name,
      quantity: row.quantity,
      reorderThreshold: row.reorder_threshold,
      expiresOn: row.expires_on ? dateStr(row.expires_on) : null,
      reason:
        row.expires_on && dateStr(row.expires_on) <= soon && row.quantity > row.reorder_threshold
          ? ("expiring" as const)
          : ("below_reorder" as const),
    }));
  });
}

export interface WorkOrderCosts {
  workOrderId: string;
  manualCostCents: number;
  stockCostCents: number;
  totalCents: number;
  movements: { itemName: string; delta: number; unitCostCents: number; costCents: number }[];
}

export async function getWorkOrderCosts(
  pool: Pool,
  context: TenantContext,
  workOrderId: string,
): Promise<WorkOrderCosts> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const order = await client.query<{ cost_cents: number }>(
      `SELECT cost_cents FROM work_orders WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, workOrderId],
    );
    const manual = order.rows[0]?.cost_cents;
    if (manual === undefined) throw new NotFoundError("Work order not found");
    const movements = await client.query<{
      name: string;
      delta: number;
      unit_cost_cents: string;
    }>(
      `SELECT i.name, m.delta, i.unit_cost_cents
         FROM stock_movements m
         JOIN stock_items i ON i.id = m.item_id AND i.tenant_id = m.tenant_id
        WHERE m.tenant_id = $1 AND m.work_order_id = $2
        ORDER BY m.created_at ASC`,
      [context.tenantId, workOrderId],
    );
    const mapped = movements.rows.map((row) => {
      const unit = Number(row.unit_cost_cents);
      return {
        itemName: row.name,
        delta: row.delta,
        unitCostCents: unit,
        costCents: -row.delta * unit,
      };
    });
    const stockCost = mapped.reduce((sum, m) => sum + m.costCents, 0);
    return {
      workOrderId,
      manualCostCents: Number(manual),
      stockCostCents: stockCost,
      totalCents: Number(manual) + stockCost,
      movements: mapped,
    };
  });
}

export interface BackofficeSummary {
  incidentsByStatus: Record<string, number>;
  openWorkOrders: number;
  maintenanceDue30d: number;
  vehicleExpiries30d: number;
  contractsExpiring: number;
  stockAlerts: number;
  serviceRequestsByStatus: Record<string, number>;
  serviceRequestSlaBreaches: number;
  complaintSlaBreaches: number;
  csatAverage: number | null;
  csatTotal: number;
  invoicesOverdue: number;
  invoicesOutstandingCents: number;
}

export async function getBackofficeSummary(
  pool: Pool,
  context: TenantContext,
): Promise<BackofficeSummary> {
  const vehicleExpiries = (await listVehicleExpiries(pool, context, 30)).length;
  const contractsExpiring = (await listContractsExpiringSoon(pool, context)).length;
  const stockAlerts = (await listStockAlerts(pool, context)).length;
  const allInvoices = await listInvoices(pool, context).catch(() => []);
  const invoicesOverduePre = allInvoices.filter((i) => i.status === "overdue").length;
  const invoicesOutstandingPre = allInvoices
    .filter((i) => i.status !== "paid" && i.status !== "cancelled")
    .reduce(
      (sum, i) =>
        sum + i.instalments.filter((p) => !p.paid).reduce((s, p) => s + p.amountCents, 0),
      0,
    );
  return withTenantTransaction(pool, scope(context), async (client) => {
    const count = async (sql: string, params: unknown[] = [context.tenantId]) => {
      const result = await client.query<{ count: string }>(sql, params);
      return Number(result.rows[0]?.count ?? 0);
    };
    const incidents = await client.query<{ status: string; count: string }>(
      `SELECT status, COUNT(*)::text AS count FROM incidents
        WHERE tenant_id = $1 GROUP BY status`,
      [context.tenantId],
    );
    const incidentsByStatus: Record<string, number> = {};
    for (const row of incidents.rows) incidentsByStatus[row.status] = Number(row.count);

    const requests = await client.query<{ status: string; count: string }>(
      `SELECT status, COUNT(*)::text AS count FROM service_requests
        WHERE tenant_id = $1 AND NOT is_draft GROUP BY status`,
      [context.tenantId],
    );
    const serviceRequestsByStatus: Record<string, number> = {};
    for (const row of requests.rows) serviceRequestsByStatus[row.status] = Number(row.count);

    const csat = await client.query<{ count: string; avg: string | null }>(
      `SELECT COUNT(*)::text AS count, AVG(score)::text AS avg
         FROM csat_responses WHERE tenant_id = $1`,
      [context.tenantId],
    );

    return {
      incidentsByStatus,
      openWorkOrders: await count(
        `SELECT COUNT(*)::text AS count FROM work_orders WHERE tenant_id = $1 AND status IN ('open', 'scheduled', 'in_progress')`,
      ),
      maintenanceDue30d: await count(
        `SELECT COUNT(*)::text AS count FROM maintenance_plans
          WHERE tenant_id = $1 AND active AND next_due_on <= CURRENT_DATE + interval '30 days'`,
      ),
      vehicleExpiries30d: vehicleExpiries,
      contractsExpiring,
      stockAlerts,
      serviceRequestsByStatus,
      serviceRequestSlaBreaches: await count(
        `SELECT COUNT(*)::text AS count FROM service_requests
          WHERE tenant_id = $1 AND NOT is_draft AND legal_deadline_at < now()
            AND status NOT IN ('answered', 'concluded', 'rejected')`,
      ),
      complaintSlaBreaches: await count(
        `SELECT COUNT(*)::text AS count FROM citizen_complaints
          WHERE tenant_id = $1 AND sla_deadline_at < now() AND status NOT IN ('answered', 'concluded')`,
      ),
      csatAverage: csat.rows[0]?.avg === null || csat.rows[0] === undefined ? null : Number(csat.rows[0].avg),
      csatTotal: Number(csat.rows[0]?.count ?? 0),
      invoicesOverdue: invoicesOverduePre,
      invoicesOutstandingCents: invoicesOutstandingPre,
    };
  });
}

export function backofficeSummaryToCsv(summary: BackofficeSummary): string {
  const lines: string[] = ["metric,value"];
  const push = (metric: string, value: string | number) =>
    lines.push(`${metric},${String(value).replaceAll(",", " ")}`);
  for (const [status, count] of Object.entries(summary.incidentsByStatus)) {
    push(`incidents_${status}`, count);
  }
  push("open_work_orders", summary.openWorkOrders);
  push("maintenance_due_30d", summary.maintenanceDue30d);
  push("vehicle_expiries_30d", summary.vehicleExpiries30d);
  push("contracts_expiring", summary.contractsExpiring);
  push("stock_alerts", summary.stockAlerts);
  for (const [status, count] of Object.entries(summary.serviceRequestsByStatus)) {
    push(`service_requests_${status}`, count);
  }
  push("service_request_sla_breaches", summary.serviceRequestSlaBreaches);
  push("complaint_sla_breaches", summary.complaintSlaBreaches);
  push("csat_total", summary.csatTotal);
  push("csat_average", summary.csatAverage ?? "");
  push("invoices_overdue", summary.invoicesOverdue);
  push("invoices_outstanding_cents", summary.invoicesOutstandingCents);
  return `${lines.join("\n")}\n`;
}

// ─── AI governance ───────────────────────────────────────────────────────────

export const TRIAGE_RULES: { keywords: string[]; unit: string }[] = [
  { keywords: ["buraco", "pavimento", "calcada", "calçada", "via publica", "via pública", "sinal"], unit: "Vias e mobilidade" },
  { keywords: ["luz", "iluminacao", "iluminação", "lampada", "lâmpada"], unit: "Iluminação pública" },
  { keywords: ["lixo", "residuo", "resíduo", "ecoponto", "limpeza"], unit: "Higiene urbana e resíduos" },
  { keywords: ["agua", "água", "fuga", "esgoto", "saneamento"], unit: "Águas e saneamento" },
  { keywords: ["arvore", "árvore", "vegetacao", "vegetação", "parque", "jardim"], unit: "Espaços verdes" },
  { keywords: ["ruido", "ruído", "barulho"], unit: "Fiscalização municipal" },
  { keywords: ["animal", "cão", "gato", "cro"], unit: "Bem-estar animal (CRO)" },
  { keywords: ["incendio", "incêndio", "cheia", "inundacao", "inundação"], unit: "Proteção civil" },
];

export function suggestTriageUnit(text: string): { unit: string; rationale: string } {
  const normalized = text.toLowerCase();
  for (const rule of TRIAGE_RULES) {
    const hit = rule.keywords.find((keyword) => normalized.includes(keyword));
    if (hit) {
      return {
        unit: rule.unit,
        rationale: `Keyword "${hit}" matched the ${rule.unit} routing rule`,
      };
    }
  }
  return {
    unit: "Atendimento geral",
    rationale: "No routing rule matched; default triage queue",
  };
}

export async function createAiSystem(
  pool: Pool,
  context: TenantContext,
  input: CreateAiSystemRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO ai_systems (tenant_id, name, purpose, risk_level, human_review_required, owner_name, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        context.tenantId,
        input.name,
        input.purpose,
        input.riskLevel,
        input.humanReviewRequired,
        input.ownerName,
        context.userId,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export async function listAiSystems(pool: Pool, context: TenantContext) {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      purpose: string;
      risk_level: string;
      human_review_required: boolean;
      owner_name: string;
      status: string;
    }>(
      `SELECT id, name, purpose, risk_level, human_review_required, owner_name, status
         FROM ai_systems WHERE tenant_id = $1 ORDER BY name`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      purpose: row.purpose,
      riskLevel: row.risk_level,
      humanReviewRequired: row.human_review_required,
      ownerName: row.owner_name,
      status: row.status,
    }));
  });
}

export async function suggestTriage(
  pool: Pool,
  context: TenantContext,
  input: AiTriageSuggestionRequest,
) {
  const suggestion = suggestTriageUnit(input.text);
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO ai_triage_suggestions
         (tenant_id, subject_type, subject_id, suggested_unit, rationale, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, created_at`,
      [
        context.tenantId,
        input.subjectType,
        input.subjectId,
        suggestion.unit,
        suggestion.rationale,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      suggestedUnit: suggestion.unit,
      rationale: suggestion.rationale,
      decision: null as string | null,
      createdAt: row.created_at.toISOString(),
    };
  });
}

export async function decideTriageSuggestion(
  pool: Pool,
  context: TenantContext,
  id: string,
  decision: "accepted" | "rejected",
) {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; decision: string }>(
      `UPDATE ai_triage_suggestions
          SET decision = $3, decided_by = $4, decided_at = now()
        WHERE tenant_id = $1 AND id = $2 AND decision IS NULL
        RETURNING id, decision`,
      [context.tenantId, id, decision, context.userId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Suggestion not found or already decided");
    return row;
  });
}

// ─── CIM federation read (grantor resources) ─────────────────────────────────

export async function listFederatedResources(
  pool: Pool,
  context: TenantContext,
  grantorTenantId: string,
) {
  return withTenantTransaction(
    pool,
    { tenantId: grantorTenantId, actorId: context.userId },
    async (client) => {
      const result = await client.query<{
        id: string;
        name: string;
        kind: string;
        status: string;
      }>(
        `SELECT id, name, kind, status FROM resources
          WHERE tenant_id = $1 ORDER BY name LIMIT 200`,
        [grantorTenantId],
      );
      return result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.kind,
        status: row.status,
      }));
    },
  );
}
