import { z } from "zod";

// ─── Assets (EAM) ────────────────────────────────────────────────────────────

export const ASSET_STATUSES = ["in_service", "maintenance", "retired"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const createAssetRequestSchema = z.object({
  code: z.string().trim().min(1).max(60),
  name: z.string().trim().min(2).max(200),
  kind: z.string().trim().min(1).max(100),
  location: z.string().trim().max(200).optional(),
  acquiredOn: z.string().date().optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type CreateAssetRequest = z.infer<typeof createAssetRequestSchema>;

export const assetSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  kind: z.string(),
  location: z.string().nullable(),
  status: z.enum(ASSET_STATUSES),
  acquiredOn: z.string().nullable(),
});
export type Asset = z.infer<typeof assetSchema>;

export const createMaintenancePlanRequestSchema = z.object({
  assetId: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  intervalMonths: z.number().int().min(1).max(120),
  nextDueOn: z.string().date(),
});
export type CreateMaintenancePlanRequest = z.infer<
  typeof createMaintenancePlanRequestSchema
>;

export const recordAssetInspectionRequestSchema = z.object({
  assetId: z.string().uuid(),
  performedOn: z.string().date(),
  result: z.enum(["ok", "issues"]),
  notes: z.string().trim().max(2000).optional(),
});
export type RecordAssetInspectionRequest = z.infer<
  typeof recordAssetInspectionRequestSchema
>;

// ─── Fleet ───────────────────────────────────────────────────────────────────

export const createVehicleRequestSchema = z.object({
  plate: z.string().trim().min(4).max(16),
  label: z.string().trim().min(1).max(200),
  insuranceExpiresOn: z.string().date().optional(),
  inspectionExpiresOn: z.string().date().optional(),
  nextServiceOn: z.string().date().optional(),
});
export type CreateVehicleRequest = z.infer<typeof createVehicleRequestSchema>;

export const vehicleSchema = z.object({
  id: z.string().uuid(),
  plate: z.string(),
  label: z.string(),
  insuranceExpiresOn: z.string().nullable(),
  inspectionExpiresOn: z.string().nullable(),
  nextServiceOn: z.string().nullable(),
  active: z.boolean(),
});
export type Vehicle = z.infer<typeof vehicleSchema>;

export const createFuelLogRequestSchema = z.object({
  vehicleId: z.string().uuid(),
  litres: z.number().positive().max(10000),
  costCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  odometerKm: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  loggedOn: z.string().date().optional(),
});
export type CreateFuelLogRequest = z.infer<typeof createFuelLogRequestSchema>;

export const createVehicleReservationRequestSchema = z.object({
  vehicleId: z.string().uuid(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  purpose: z.string().trim().min(2).max(500),
});
export type CreateVehicleReservationRequest = z.infer<
  typeof createVehicleReservationRequestSchema
>;

// ─── Internal dispatches with hash signature ─────────────────────────────────

export const createDispatchRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  body: z.string().trim().min(1).max(20000),
  documentId: z.string().uuid().optional(),
});
export type CreateDispatchRequest = z.infer<typeof createDispatchRequestSchema>;

export const dispatchSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  documentId: z.string().nullable(),
  status: z.enum(["draft", "signed", "archived"]),
  signatureHash: z.string().nullable(),
  signedAt: z.string().nullable(),
  signedBy: z.string().nullable(),
  createdAt: z.string(),
});
export type Dispatch = z.infer<typeof dispatchSchema>;

// ─── Treasury invoices ───────────────────────────────────────────────────────

export const createInvoiceRequestSchema = z.object({
  description: z.string().trim().min(2).max(300),
  amountCents: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  dueOn: z.string().date(),
  citizenEmail: z.string().email().max(254).optional(),
  instalments: z.number().int().min(1).max(24).default(1),
});
export type CreateInvoiceRequest = z.infer<typeof createInvoiceRequestSchema>;

export const invoiceSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  description: z.string(),
  amountCents: z.number(),
  dueOn: z.string(),
  status: z.enum(["issued", "paid", "overdue", "cancelled", "partially_paid"]),
  instalments: z.array(
    z.object({
      seq: z.number(),
      amountCents: z.number(),
      dueOn: z.string(),
      paid: z.boolean(),
      reference: z.string().nullable(),
    }),
  ),
});
export type Invoice = z.infer<typeof invoiceSchema>;

// ─── Managed contracts ───────────────────────────────────────────────────────

export const createManagedContractRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  supplier: z.string().trim().min(2).max(200),
  amountCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  startsOn: z.string().date(),
  endsOn: z.string().date(),
  guaranteeCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  managerName: z.string().trim().min(2).max(200),
  renewalAlertDays: z.number().int().min(1).max(365).default(90),
});
export type CreateManagedContractRequest = z.infer<
  typeof createManagedContractRequestSchema
>;

export const managedContractSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  supplier: z.string(),
  amountCents: z.number(),
  startsOn: z.string(),
  endsOn: z.string(),
  guaranteeCents: z.number(),
  managerName: z.string(),
  renewalAlertDays: z.number(),
});
export type ManagedContract = z.infer<typeof managedContractSchema>;

// ─── Employee portal ─────────────────────────────────────────────────────────

export const LEAVE_KINDS = ["vacation", "shift_swap", "training", "other"] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];

export const createLeaveRequestRequestSchema = z.object({
  kind: z.enum(LEAVE_KINDS),
  startsOn: z.string().date(),
  endsOn: z.string().date(),
  notes: z.string().trim().max(1000).optional(),
});
export type CreateLeaveRequestRequest = z.infer<
  typeof createLeaveRequestRequestSchema
>;

export const createAnnouncementRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  body: z.string().trim().min(1).max(5000),
  pinned: z.boolean().default(false),
});
export type CreateAnnouncementRequest = z.infer<
  typeof createAnnouncementRequestSchema
>;

export const createSafetyReportRequestSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: z.string().trim().min(3).max(5000),
  location: z.string().trim().max(300).optional(),
});
export type CreateSafetyReportRequest = z.infer<
  typeof createSafetyReportRequestSchema
>;

// ─── GED (documents) ─────────────────────────────────────────────────────────

export const createDocumentFolderRequestSchema = z.object({
  name: z.string().trim().min(1).max(150),
  parentId: z.string().uuid().optional(),
});
export type CreateDocumentFolderRequest = z.infer<
  typeof createDocumentFolderRequestSchema
>;

export const updateDocumentGedRequestSchema = z.object({
  folderId: z.string().uuid().nullable().optional(),
  retentionUntil: z.string().date().nullable().optional(),
  legalHold: z.boolean().optional(),
});
export type UpdateDocumentGedRequest = z.infer<
  typeof updateDocumentGedRequestSchema
>;

export const linkDocumentVersionRequestSchema = z.object({
  previousDocumentId: z.string().uuid(),
});
export type LinkDocumentVersionRequest = z.infer<
  typeof linkDocumentVersionRequestSchema
>;
