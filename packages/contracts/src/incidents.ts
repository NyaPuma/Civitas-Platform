import { z } from "zod";

export const INCIDENT_TYPES = [
  "fire",
  "flood",
  "road_accident",
  "medical",
  "hazmat",
  "other",
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const INCIDENT_STATUSES = ["reported", "active", "resolved"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const createIncidentRequestSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(5000).optional(),
  type: z.enum(INCIDENT_TYPES),
  severity: z.enum(INCIDENT_SEVERITIES),
  location: z.string().trim().max(200).optional(),
});
export type CreateIncidentRequest = z.infer<typeof createIncidentRequestSchema>;

export const updateIncidentRequestSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
  expectedVersion: z.number().int().positive(),
});
export type UpdateIncidentRequest = z.infer<typeof updateIncidentRequestSchema>;

export const incidentSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  type: z.enum(INCIDENT_TYPES),
  severity: z.enum(INCIDENT_SEVERITIES),
  status: z.enum(INCIDENT_STATUSES),
  location: z.string().nullable(),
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
