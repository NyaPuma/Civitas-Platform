import { z } from "zod";

export const INCIDENT_TYPES = [
  "fire",
  "flood",
  "road_accident",
  "road_closure",
  "medical",
  "hazmat",
  "other",
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const INCIDENT_STATUSES = ["reported", "active", "resolved"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_SOURCES = ["staff", "public_report"] as const;
export type IncidentSource = (typeof INCIDENT_SOURCES)[number];

/** Canonical citizen-report categories; labels are presentation only. */
export const REPORT_CATEGORIES = [
  "pothole",
  "lighting",
  "waste",
  "signage",
  "vegetation",
  "obstacle",
  "water_leak",
  "invasive_species",
  "animal_welfare",
  "other",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** A WGS84 point. Bounds are checked here so bad coordinates never reach PostGIS. */
export const incidentGeometrySchema = z.object({
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
});
export type IncidentGeometry = z.infer<typeof incidentGeometrySchema>;

export const createIncidentRequestSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(5000).optional(),
  type: z.enum(INCIDENT_TYPES),
  severity: z.enum(INCIDENT_SEVERITIES),
  location: z.string().trim().max(200).optional(),
  geometry: incidentGeometrySchema.optional(),
});
export type CreateIncidentRequest = z.infer<typeof createIncidentRequestSchema>;

export const updateIncidentRequestSchema = z
  .object({
    status: z.enum(INCIDENT_STATUSES).optional(),
    type: z.enum(INCIDENT_TYPES).optional(),
    severity: z.enum(INCIDENT_SEVERITIES).optional(),
    // Nullable so staff can clear a wrongly placed point.
    geometry: incidentGeometrySchema.nullable().optional(),
    expectedVersion: z.number().int().positive(),
  })
  .refine(
    (value) =>
      value.status !== undefined ||
      value.type !== undefined ||
      value.severity !== undefined ||
      value.geometry !== undefined,
    { message: "At least one field to update is required" },
  );
export type UpdateIncidentRequest = z.infer<typeof updateIncidentRequestSchema>;

/**
 * Sanitized public projection of a located incident: no title, description,
 * location text or report category ever leaves the service on this shape.
 * `reference` is the incident id.
 */
export const publicIncidentPinSchema = z.object({
  reference: z.string().uuid(),
  type: z.enum(INCIDENT_TYPES),
  severity: z.enum(INCIDENT_SEVERITIES),
  status: z.enum(INCIDENT_STATUSES),
  geometry: incidentGeometrySchema,
  updatedAt: z.string(),
});
export type PublicIncidentPin = z.infer<typeof publicIncidentPinSchema>;

/**
 * Anonymous citizen report. No personal data is accepted or stored. The
 * `honeypot` field is invisible to people: a filled value means a bot, and
 * the service silently drops the submission with a success-shaped reply.
 */
export const publicReportRequestSchema = z.object({
  category: z.enum(REPORT_CATEGORIES),
  text: z.string().trim().min(1).max(2000).optional(),
  geometry: incidentGeometrySchema,
  honeypot: z.string().max(200).optional(),
});
export type PublicReportRequest = z.infer<typeof publicReportRequestSchema>;

export const publicReportResponseSchema = z.object({
  reference: z.string().uuid(),
  trackingCode: z.string(),
  merged: z.boolean(),
});
export type PublicReportResponse = z.infer<typeof publicReportResponseSchema>;

/**
 * One step of the public tracking timeline. Steps are named for citizens
 * (submitted, accepted, resolved), not with the internal incident
 * statuses, and only steps that occurred are listed.
 */
export const publicIncidentTrackingTimelineStepSchema = z.object({
  status: z.enum(["submitted", "accepted", "resolved"]),
  at: z.string(),
});
export type PublicIncidentTrackingTimelineStep = z.infer<
  typeof publicIncidentTrackingTimelineStepSchema
>;

/**
 * Sanitized public tracking projection for whoever holds the report's
 * tracking code: category, status, timestamps, also-reported count and
 * SLA date only - never geometry, free text, or actor ids. Unknown and
 * malformed codes answer the same generic 404 at the route.
 */
export const publicIncidentTrackingSchema = z.object({
  category: z.enum(REPORT_CATEGORIES),
  status: z.enum(INCIDENT_STATUSES),
  submittedAt: z.string(),
  acceptedAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  alsoSeenCount: z.number().int().min(0),
  slaDueAt: z.string().nullable(),
  timeline: z.array(publicIncidentTrackingTimelineStepSchema),
});
export type PublicIncidentTracking = z.infer<
  typeof publicIncidentTrackingSchema
>;

/** Single-object response: the tracking projection is returned unwrapped,
 * like a single incident, not in an `items` list like the public pins. */
export const publicIncidentTrackingResponseSchema =
  publicIncidentTrackingSchema;
export type PublicIncidentTrackingResponse = z.infer<
  typeof publicIncidentTrackingResponseSchema
>;

export const publicIncidentPinsResponseSchema = z.object({
  items: z.array(publicIncidentPinSchema),
});
export type PublicIncidentPinsResponse = z.infer<
  typeof publicIncidentPinsResponseSchema
>;

export const incidentSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  type: z.enum(INCIDENT_TYPES),
  severity: z.enum(INCIDENT_SEVERITIES),
  status: z.enum(INCIDENT_STATUSES),
  location: z.string().nullable(),
  geometry: incidentGeometrySchema.nullable(),
  source: z.enum(INCIDENT_SOURCES),
  // Canonical citizen-report category (e.g. "pothole"); null for staff incidents.
  reportCategory: z.enum(REPORT_CATEGORIES).nullable(),
  // Citizen-facing tracking code; null for staff-created incidents.
  trackingCode: z.string().nullable(),
  alsoSeenCount: z.number().int().min(0),
  slaDueAt: z.string().nullable(),
  version: z.number().int().positive(),
  occurredAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Incident = z.infer<typeof incidentSchema>;

export const listIncidentsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(300).optional(),
  updatedSince: z.string().datetime().optional(),
  status: z.enum(INCIDENT_STATUSES).optional(),
  type: z.enum(INCIDENT_TYPES).optional(),
  severity: z.enum(INCIDENT_SEVERITIES).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});
export type ListIncidentsQuery = z.infer<typeof listIncidentsQuerySchema>;

export const incidentHistoryEntrySchema = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  action: z.enum([
    "created",
    "status_changed",
    "resource_assigned",
    "resource_removed",
  ]),
  fromStatus: z.enum(INCIDENT_STATUSES).nullable(),
  toStatus: z.enum(INCIDENT_STATUSES).nullable(),
  actorUserId: z.string().uuid(),
  occurredAt: z.string(),
});
export type IncidentHistoryEntry = z.infer<typeof incidentHistoryEntrySchema>;

export const incidentHistoryResponseSchema = z.object({
  items: z.array(incidentHistoryEntrySchema),
});
export type IncidentHistoryResponse = z.infer<
  typeof incidentHistoryResponseSchema
>;

export const assignResourceRequestSchema = z.object({
  resourceId: z.string().uuid(),
  expectedIncidentVersion: z.number().int().positive(),
});
export type AssignResourceRequest = z.infer<typeof assignResourceRequestSchema>;

export const incidentResourceAssignmentSchema = z.object({
  id: z.string().uuid(),
  resourceId: z.string().uuid(),
  resourceName: z.string(),
  resourceKind: z.string(),
  resourceStatus: z.string(),
  assignedAt: z.string(),
});
export type IncidentResourceAssignment = z.infer<
  typeof incidentResourceAssignmentSchema
>;

export const listAssignmentsResponseSchema = z.object({
  items: z.array(incidentResourceAssignmentSchema),
});
export type ListAssignmentsResponse = z.infer<
  typeof listAssignmentsResponseSchema
>;

export const listIncidentsResponseSchema = z.object({
  items: z.array(incidentSchema),
  nextCursor: z.string().nullable(),
});
export type ListIncidentsResponse = z.infer<typeof listIncidentsResponseSchema>;
