import { z } from "zod";

// ─── Service forms (Balcão Único) ────────────────────────────────────────────

export const SERVICE_FORM_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "date",
  "select",
  "checkbox",
] as const;
export type ServiceFormFieldType = (typeof SERVICE_FORM_FIELD_TYPES)[number];

export const serviceFormFieldSchema = z.object({
  key: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(200),
  type: z.enum(SERVICE_FORM_FIELD_TYPES),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});
export type ServiceFormField = z.infer<typeof serviceFormFieldSchema>;

export const createServiceFormRequestSchema = z.object({
  serviceKey: z.string().trim().min(2).max(80),
  title: z.string().trim().min(3).max(200),
  fields: z.array(serviceFormFieldSchema).min(1).max(40),
  slaDays: z.number().int().min(1).max(365).default(30),
});
export type CreateServiceFormRequest = z.infer<
  typeof createServiceFormRequestSchema
>;

export const serviceFormSchema = z.object({
  id: z.string().uuid(),
  serviceKey: z.string(),
  title: z.string(),
  version: z.number(),
  fields: z.array(serviceFormFieldSchema),
  slaDays: z.number(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type ServiceForm = z.infer<typeof serviceFormSchema>;

// ─── Service requests ────────────────────────────────────────────────────────

export const SERVICE_REQUEST_STATUSES = [
  "submitted",
  "in_review",
  "missing_info",
  "answered",
  "concluded",
  "rejected",
] as const;
export type ServiceRequestStatus = (typeof SERVICE_REQUEST_STATUSES)[number];

export const representationSchema = z.object({
  representativeName: z.string().trim().min(2).max(200),
  representedName: z.string().trim().min(2).max(200),
  relationship: z.string().trim().min(1).max(200),
  declarationAccepted: z.literal(true),
});
export type Representation = z.infer<typeof representationSchema>;

export const submitServiceRequestSchema = z.object({
  serviceKey: z.string().trim().min(2).max(80),
  citizenName: z.string().trim().min(2).max(200),
  citizenEmail: z.string().email().max(254),
  subject: z.string().trim().min(3).max(300),
  answers: z.record(z.string(), z.unknown()).default({}),
  representation: representationSchema.optional(),
  attachmentDocumentIds: z.array(z.string().uuid()).max(10).default([]),
});
export type SubmitServiceRequest = z.infer<typeof submitServiceRequestSchema>;

export const serviceRequestCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.enum(SERVICE_REQUEST_STATUSES),
  legalDeadlineAt: z.string(),
  createdAt: z.string(),
});
export type ServiceRequestCreated = z.infer<
  typeof serviceRequestCreatedSchema
>;

export const serviceRequestDraftCreatedSchema =
  serviceRequestCreatedSchema.extend({ draftToken: z.string() });
export type ServiceRequestDraftCreated = z.infer<
  typeof serviceRequestDraftCreatedSchema
>;

export const serviceRequestStatusRequestSchema = z.object({
  code: z.string().trim().min(4).max(40),
  email: z.string().email().max(254),
});
export type ServiceRequestStatusRequest = z.infer<
  typeof serviceRequestStatusRequestSchema
>;

export const serviceRequestMessageSchema = z.object({
  id: z.string().uuid(),
  authorKind: z.enum(["citizen", "staff"]),
  body: z.string(),
  deadlineAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ServiceRequestMessage = z.infer<
  typeof serviceRequestMessageSchema
>;

export const serviceRequestStatusSchema = z.object({
  code: z.string(),
  serviceKey: z.string(),
  subject: z.string(),
  status: z.enum(SERVICE_REQUEST_STATUSES),
  legalDeadlineAt: z.string(),
  answer: z.string().nullable(),
  messages: z.array(serviceRequestMessageSchema),
  createdAt: z.string(),
});
export type ServiceRequestStatusResult = z.infer<
  typeof serviceRequestStatusSchema
>;

export const createServiceRequestMessageSchema = z.object({
  code: z.string().trim().min(4).max(40),
  email: z.string().email().max(254),
  body: z.string().trim().min(1).max(5000),
});
export type CreateServiceRequestMessage = z.infer<
  typeof createServiceRequestMessageSchema
>;

// ─── Appointments ────────────────────────────────────────────────────────────

export const createAppointmentServiceRequestSchema = z.object({
  name: z.string().trim().min(2).max(200),
  location: z.string().trim().min(1).max(300),
  slotMinutes: z.number().int().min(5).max(240).default(30),
});
export type CreateAppointmentServiceRequest = z.infer<
  typeof createAppointmentServiceRequestSchema
>;

export const appointmentServiceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  location: z.string(),
  slotMinutes: z.number(),
  active: z.boolean(),
});
export type AppointmentService = z.infer<typeof appointmentServiceSchema>;

export const bookAppointmentRequestSchema = z.object({
  serviceId: z.string().uuid(),
  citizenName: z.string().trim().min(2).max(200),
  citizenEmail: z.string().email().max(254),
  startsAt: z.string().datetime(),
});
export type BookAppointmentRequest = z.infer<
  typeof bookAppointmentRequestSchema
>;

export const appointmentBookingCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  startsAt: z.string(),
  status: z.string(),
});
export type AppointmentBookingCreated = z.infer<
  typeof appointmentBookingCreatedSchema
>;

// ─── Payments (MB-style references) ──────────────────────────────────────────

export const PAYMENT_STATUSES = [
  "pending",
  "paid",
  "failed",
  "cancelled",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const createPaymentReferenceRequestSchema = z.object({
  description: z.string().trim().min(2).max(300),
  amountCents: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  citizenEmail: z.string().email().max(254).optional(),
  serviceRequestId: z.string().uuid().optional(),
});
export type CreatePaymentReferenceRequest = z.infer<
  typeof createPaymentReferenceRequestSchema
>;

export const paymentReferenceSchema = z.object({
  id: z.string().uuid(),
  entity: z.string(),
  reference: z.string(),
  description: z.string(),
  amountCents: z.number(),
  status: z.enum(PAYMENT_STATUSES),
  citizenEmail: z.string().nullable(),
  serviceRequestId: z.string().uuid().nullable(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PaymentReference = z.infer<typeof paymentReferenceSchema>;

export const paymentStatusRequestSchema = z.object({
  reference: z.string().trim().min(9).max(12),
});
export type PaymentStatusRequest = z.infer<typeof paymentStatusRequestSchema>;

// ─── Complaints / suggestions / compliments ──────────────────────────────────

export const COMPLAINT_KINDS = ["complaint", "suggestion", "compliment"] as const;
export type ComplaintKind = (typeof COMPLAINT_KINDS)[number];

export const createComplaintRequestSchema = z.object({
  kind: z.enum(COMPLAINT_KINDS),
  subject: z.string().trim().min(3).max(300),
  body: z.string().trim().min(3).max(5000),
  organizationalUnit: z.string().trim().min(1).max(200),
  citizenName: z.string().trim().min(2).max(200).optional(),
  citizenEmail: z.string().email().max(254).optional(),
});
export type CreateComplaintRequest = z.infer<
  typeof createComplaintRequestSchema
>;

export const complaintCreatedSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: z.string(),
  slaDeadlineAt: z.string(),
});
export type ComplaintCreated = z.infer<typeof complaintCreatedSchema>;

// ─── CSAT ────────────────────────────────────────────────────────────────────

export const CSAT_SUBJECT_TYPES = ["incident", "service_request"] as const;
export type CsatSubjectType = (typeof CSAT_SUBJECT_TYPES)[number];

export const createCsatRequestSchema = z.object({
  subjectType: z.enum(CSAT_SUBJECT_TYPES),
  subjectCode: z.string().trim().min(4).max(40),
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});
export type CreateCsatRequest = z.infer<typeof createCsatRequestSchema>;

export const csatCreatedSchema = z.object({
  id: z.string().uuid(),
  createdAt: z.string(),
});
export type CsatCreated = z.infer<typeof csatCreatedSchema>;
