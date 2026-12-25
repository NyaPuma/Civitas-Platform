import { z } from "zod";

export const EVENT_TYPES = [
  "operations.incident.created",
  "operations.incident.updated",
  "operations.resource.created",
  "operations.resource.updated",
  "operations.incident.resource_assigned",
  "operations.incident.resource_removed",
  "geospatial.layer.import.requested",
  "geospatial.support-point.created",
  "geospatial.support-point.updated",
  "geospatial.territorial-assessment.created",
  "geospatial.territorial-assessment.updated",
  "geospatial.territorial-assessment.analysis.requested",
  "geospatial.territorial-assessment.analysis.completed",
  "geospatial.territorial-assessment.analysis.failed",
  "documents.document.uploaded",
  "documents.document.deleted",
  "documents.document.updated",
  "participation.cycle.published",
  "participation.proposal.submitted",
  "participation.proposal.approved",
  "participation.proposal.rejected",
  "participation.voting.opened",
  "participation.voting.closed",
  "participation.eligibility.imported",
  "participation.results.published",
  "participation.meeting.published",
  "participation.resolution.recorded",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const eventEnvelopeSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.enum(EVENT_TYPES),
  schemaVersion: z.literal(1),
  tenantId: z.string().uuid(),
  actor: z.object({
    type: z.enum(["user", "service"]),
    id: z.string().uuid(),
  }),
  aggregate: z.object({
    type: z.string().min(1),
    id: z.string().uuid(),
    version: z.number().int().positive(),
  }),
  occurredAt: z.string().datetime(),
  correlationId: z.string().uuid(),
  traceparent: z.string().optional(),
  data: z.record(z.string(), z.unknown()),
});
export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

export function eventSubject(eventType: EventType): string {
  return `civitas.events.${eventType}`;
}

export const EVENT_STREAM = "CIVITAS_EVENTS";
export const EVENT_SUBJECT_PREFIX = "civitas.events";
export const DEAD_LETTER_PREFIX = "civitas.events.dlq";
