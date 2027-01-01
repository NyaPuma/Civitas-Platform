import { z } from "zod";
import { paginationSchema } from "./content.ts";
import { incidentGeometrySchema, INCIDENT_STATUSES } from "./incidents.ts";

// ─── Operation log ───────────────────────────────────────────────────────────

export const OPERATION_LOG_KINDS = ["note", "decision", "action", "handover"] as const;
export type OperationLogKind = (typeof OPERATION_LOG_KINDS)[number];

export const createOperationLogEntryRequestSchema = z.object({
  incidentId: z.string().uuid().optional(),
  kind: z.enum(OPERATION_LOG_KINDS).default("note"),
  body: z.string().trim().min(1).max(5000),
  mentions: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
});
export type CreateOperationLogEntryRequest = z.infer<
  typeof createOperationLogEntryRequestSchema
>;

export const operationLogEntrySchema = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid().nullable(),
  kind: z.enum(OPERATION_LOG_KINDS),
  body: z.string(),
  mentions: z.array(z.string()),
  actorUserId: z.string().uuid(),
  createdAt: z.string(),
});
export type OperationLogEntry = z.infer<typeof operationLogEntrySchema>;

export const listOperationLogResponseSchema = z.object({
  items: z.array(operationLogEntrySchema),
  pagination: paginationSchema.optional(),
});
export type ListOperationLogResponse = z.infer<
  typeof listOperationLogResponseSchema
>;

// ─── Emergency plans ─────────────────────────────────────────────────────────

export const PLAN_KINDS = [
  "municipal",
  "flood",
  "wildfire",
  "earthquake",
  "blizzard",
  "industrial",
  "other",
] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export const PLAN_ACTIVATION_LEVELS = [
  "inactive",
  "alert",
  "contingency",
  "emergency",
] as const;
export type PlanActivationLevel = (typeof PLAN_ACTIVATION_LEVELS)[number];

export const createEmergencyPlanRequestSchema = z.object({
  code: z.string().trim().min(2).max(40),
  title: z.string().trim().min(3).max(200),
  kind: z.enum(PLAN_KINDS).default("municipal"),
  body: z.string().trim().max(20000).default(""),
});
export type CreateEmergencyPlanRequest = z.infer<
  typeof createEmergencyPlanRequestSchema
>;

export const updateEmergencyPlanRequestSchema = z.object({
  activationLevel: z.enum(PLAN_ACTIVATION_LEVELS).optional(),
  title: z.string().trim().min(3).max(200).optional(),
  body: z.string().trim().max(20000).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateEmergencyPlanRequest = z.infer<
  typeof updateEmergencyPlanRequestSchema
>;

export const planChecklistItemInputSchema = z.object({
  roleTitle: z.string().trim().min(2).max(120),
  task: z.string().trim().min(3).max(500),
  sortOrder: z.number().int().min(0).max(100000).default(0),
});

export const addPlanChecklistItemRequestSchema = planChecklistItemInputSchema;
export type AddPlanChecklistItemRequest = z.infer<
  typeof addPlanChecklistItemRequestSchema
>;

export const planChecklistItemSchema = z.object({
  id: z.string().uuid(),
  planId: z.string().uuid(),
  roleTitle: z.string(),
  task: z.string(),
  sortOrder: z.number().int(),
  done: z.boolean(),
  doneBy: z.string().uuid().nullable(),
  doneAt: z.string().nullable(),
});
export type PlanChecklistItem = z.infer<typeof planChecklistItemSchema>;

export const emergencyPlanSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  title: z.string(),
  kind: z.enum(PLAN_KINDS),
  activationLevel: z.enum(PLAN_ACTIVATION_LEVELS),
  body: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
  checklist: z.array(planChecklistItemSchema).default([]),
});
export type EmergencyPlan = z.infer<typeof emergencyPlanSchema>;

export const listEmergencyPlansResponseSchema = z.object({
  items: z.array(emergencyPlanSchema),
  pagination: paginationSchema.optional(),
});
export type ListEmergencyPlansResponse = z.infer<
  typeof listEmergencyPlansResponseSchema
>;

// ─── Shifts ──────────────────────────────────────────────────────────────────

export const SHIFT_READINESS = ["scheduled", "ready", "on_duty", "stand_down"] as const;
export type ShiftReadiness = (typeof SHIFT_READINESS)[number];

export const createShiftRequestSchema = z
  .object({
    teamResourceId: z.string().uuid().optional(),
    displayName: z.string().trim().min(2).max(120),
    roleTitle: z.string().trim().min(2).max(120),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    readiness: z.enum(SHIFT_READINESS).default("scheduled"),
  })
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: "endsAt must be after startsAt",
  });
export type CreateShiftRequest = z.infer<typeof createShiftRequestSchema>;

export const shiftSchema = z.object({
  id: z.string().uuid(),
  teamResourceId: z.string().uuid().nullable(),
  displayName: z.string(),
  roleTitle: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  readiness: z.enum(SHIFT_READINESS),
  createdAt: z.string(),
});
export type Shift = z.infer<typeof shiftSchema>;

export const listShiftsResponseSchema = z.object({
  items: z.array(shiftSchema),
  pagination: paginationSchema.optional(),
});
export type ListShiftsResponse = z.infer<typeof listShiftsResponseSchema>;

// ─── Stock / humanitarian logistics ──────────────────────────────────────────

export const STOCK_MOVEMENT_KINDS = [
  "receipt",
  "issue",
  "adjustment",
  "distribution",
  "return",
] as const;
export type StockMovementKind = (typeof STOCK_MOVEMENT_KINDS)[number];

export const createStockItemRequestSchema = z.object({
  sku: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().min(2).max(200),
  unit: z.string().trim().min(1).max(40).default("unit"),
  quantity: z.number().int().min(0).max(10_000_000).default(0),
  reorderThreshold: z.number().int().min(0).max(10_000_000).default(0),
  unitCostCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  expiresOn: z.string().date().optional(),
  locationLabel: z.string().trim().min(1).max(200).optional(),
});
export type CreateStockItemRequest = z.infer<typeof createStockItemRequestSchema>;

export const createStockMovementRequestSchema = z.object({
  itemId: z.string().uuid(),
  kind: z.enum(STOCK_MOVEMENT_KINDS),
  delta: z.number().int().min(-10_000_000).max(10_000_000).refine((v) => v !== 0, {
    message: "delta must be non-zero",
  }),
  reason: z.string().trim().min(1).max(500).optional(),
  workOrderId: z.string().uuid().optional(),
});
export type CreateStockMovementRequest = z.infer<
  typeof createStockMovementRequestSchema
>;

export const stockItemSchema = z.object({
  id: z.string().uuid(),
  sku: z.string().nullable(),
  name: z.string(),
  unit: z.string(),
  quantity: z.number().int(),
  reorderThreshold: z.number().int(),
  unitCostCents: z.number().int().optional(),
  belowReorder: z.boolean(),
  expiresOn: z.string().nullable(),
  locationLabel: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StockItem = z.infer<typeof stockItemSchema>;

export const stockMovementSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
  kind: z.enum(STOCK_MOVEMENT_KINDS),
  delta: z.number().int(),
  workOrderId: z.string().uuid().nullable().optional(),
  reason: z.string().nullable(),
  actorUserId: z.string().uuid(),
  createdAt: z.string(),
});
export type StockMovement = z.infer<typeof stockMovementSchema>;

export const listStockItemsResponseSchema = z.object({
  items: z.array(stockItemSchema),
  pagination: paginationSchema.optional(),
});
export type ListStockItemsResponse = z.infer<typeof listStockItemsResponseSchema>;

export const listStockMovementsResponseSchema = z.object({
  items: z.array(stockMovementSchema),
  pagination: paginationSchema.optional(),
});
export type ListStockMovementsResponse = z.infer<
  typeof listStockMovementsResponseSchema
>;

// ─── Volunteers ──────────────────────────────────────────────────────────────

export const VOLUNTEER_STATUSES = [
  "registered",
  "mobilized",
  "stand_down",
  "inactive",
] as const;
export type VolunteerStatus = (typeof VOLUNTEER_STATUSES)[number];

export const createVolunteerRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  contact: z.string().trim().min(3).max(250),
  certifications: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  availabilityNote: z.string().trim().min(1).max(1000).optional(),
});
export type CreateVolunteerRequest = z.infer<typeof createVolunteerRequestSchema>;

export const updateVolunteerRequestSchema = z.object({
  status: z.enum(VOLUNTEER_STATUSES),
  expectedVersion: z.number().int().positive(),
});
export type UpdateVolunteerRequest = z.infer<typeof updateVolunteerRequestSchema>;

export const volunteerSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  contact: z.string(),
  certifications: z.array(z.string()),
  status: z.enum(VOLUNTEER_STATUSES),
  availabilityNote: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Volunteer = z.infer<typeof volunteerSchema>;

export const listVolunteersResponseSchema = z.object({
  items: z.array(volunteerSchema),
  pagination: paginationSchema.optional(),
});
export type ListVolunteersResponse = z.infer<typeof listVolunteersResponseSchema>;

// ─── Vulnerable contacts (restricted) ────────────────────────────────────────

export const createVulnerableContactRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  parish: z.string().trim().min(1).max(120).optional(),
  contact: z.string().trim().min(3).max(500),
  legalBasis: z.string().trim().min(3).max(500),
  evacuationPlan: z.string().trim().min(1).max(5000).optional(),
});
export type CreateVulnerableContactRequest = z.infer<
  typeof createVulnerableContactRequestSchema
>;

export const vulnerableContactSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  parish: z.string().nullable(),
  contact: z.string(),
  legalBasis: z.string(),
  evacuationPlan: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VulnerableContact = z.infer<typeof vulnerableContactSchema>;

export const listVulnerableContactsResponseSchema = z.object({
  items: z.array(vulnerableContactSchema),
  pagination: paginationSchema.optional(),
});
export type ListVulnerableContactsResponse = z.infer<
  typeof listVulnerableContactsResponseSchema
>;

// ─── Road closures ───────────────────────────────────────────────────────────

export const ROAD_CLOSURE_REASONS = [
  "works",
  "event",
  "emergency",
  "hazard",
  "other",
] as const;
export type RoadClosureReason = (typeof ROAD_CLOSURE_REASONS)[number];

export const createRoadClosureRequestSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    streetLabel: z.string().trim().min(2).max(300),
    reason: z.enum(ROAD_CLOSURE_REASONS).default("other"),
    detourText: z.string().trim().min(1).max(2000).optional(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    geometry: incidentGeometrySchema.optional(),
  })
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: "endsAt must be after startsAt",
  });
export type CreateRoadClosureRequest = z.infer<
  typeof createRoadClosureRequestSchema
>;

export const roadClosureSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  streetLabel: z.string(),
  reason: z.enum(ROAD_CLOSURE_REASONS),
  detourText: z.string().nullable(),
  startsAt: z.string(),
  endsAt: z.string(),
  geometry: incidentGeometrySchema.nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RoadClosure = z.infer<typeof roadClosureSchema>;

export const publicRoadClosureSchema = roadClosureSchema.omit({
  version: true,
  createdAt: true,
  updatedAt: true,
});
export type PublicRoadClosure = z.infer<typeof publicRoadClosureSchema>;

export const listRoadClosuresResponseSchema = z.object({
  items: z.array(roadClosureSchema),
  pagination: paginationSchema.optional(),
});
export type ListRoadClosuresResponse = z.infer<
  typeof listRoadClosuresResponseSchema
>;

export const listPublicRoadClosuresResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicRoadClosureSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicRoadClosuresResponse = z.infer<
  typeof listPublicRoadClosuresResponseSchema
>;

// ─── Work orders ─────────────────────────────────────────────────────────────

export const WORK_ORDER_STATUSES = [
  "open",
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type WorkOrderPriority = (typeof WORK_ORDER_PRIORITIES)[number];

export const createWorkOrderRequestSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(10000).default(""),
  incidentId: z.string().uuid().optional(),
  teamLabel: z.string().trim().min(1).max(200).optional(),
  priority: z.enum(WORK_ORDER_PRIORITIES).default("normal"),
  scheduledOn: z.string().date().optional(),
  costCents: z.number().int().min(0).max(1_000_000_000).default(0),
});
export type CreateWorkOrderRequest = z.infer<typeof createWorkOrderRequestSchema>;

export const updateWorkOrderRequestSchema = z.object({
  status: z.enum(WORK_ORDER_STATUSES).optional(),
  teamLabel: z.string().trim().min(1).max(200).nullable().optional(),
  scheduledOn: z.string().date().nullable().optional(),
  costCents: z.number().int().min(0).max(1_000_000_000).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateWorkOrderRequest = z.infer<typeof updateWorkOrderRequestSchema>;

export const workOrderSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  incidentId: z.string().uuid().nullable(),
  teamLabel: z.string().nullable(),
  status: z.enum(WORK_ORDER_STATUSES),
  priority: z.enum(WORK_ORDER_PRIORITIES),
  scheduledOn: z.string().nullable(),
  costCents: z.number().int(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkOrder = z.infer<typeof workOrderSchema>;

export const listWorkOrdersResponseSchema = z.object({
  items: z.array(workOrderSchema),
  pagination: paginationSchema.optional(),
});
export type ListWorkOrdersResponse = z.infer<typeof listWorkOrdersResponseSchema>;

// ─── After-action report + incident photos ───────────────────────────────────

export const upsertIncidentReportRequestSchema = z.object({
  lessonsLearned: z.string().trim().max(10000).default(""),
  recommendations: z.string().trim().max(10000).default(""),
});
export type UpsertIncidentReportRequest = z.infer<
  typeof upsertIncidentReportRequestSchema
>;

export const incidentReportSchema = z.object({
  incidentId: z.string().uuid(),
  lessonsLearned: z.string(),
  recommendations: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type IncidentReport = z.infer<typeof incidentReportSchema>;

export const incidentAarTimelineEntrySchema = z.object({
  action: z.string(),
  fromStatus: z.enum(INCIDENT_STATUSES).nullable(),
  toStatus: z.enum(INCIDENT_STATUSES).nullable(),
  occurredAt: z.string(),
});
export type IncidentAarTimelineEntry = z.infer<
  typeof incidentAarTimelineEntrySchema
>;

export const incidentAarSchema = z.object({
  incidentId: z.string().uuid(),
  status: z.enum(INCIDENT_STATUSES),
  createdAt: z.string(),
  firstActiveAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  timeToActiveSeconds: z.number().int().nullable(),
  timeToResolveSeconds: z.number().int().nullable(),
  timeline: z.array(incidentAarTimelineEntrySchema),
  report: incidentReportSchema.nullable(),
});
export type IncidentAar = z.infer<typeof incidentAarSchema>;

export const incidentPhotoSchema = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  sizeBytes: z.number().int().positive(),
  createdAt: z.string(),
  downloadUrl: z.string().nullable(),
});
export type IncidentPhoto = z.infer<typeof incidentPhotoSchema>;

export const listIncidentPhotosResponseSchema = z.object({
  items: z.array(incidentPhotoSchema),
});
export type ListIncidentPhotosResponse = z.infer<
  typeof listIncidentPhotosResponseSchema
>;
