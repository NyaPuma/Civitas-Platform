import { z } from "zod";

// Web Crypto is available in Node >= 19 and browsers; node:crypto here would
// pull a server-only builtin into every client bundle that imports the
// contracts barrel (e.g. the language switcher importing SUPPORTED_LOCALES).
const randomUUID = (): string => globalThis.crypto.randomUUID();

export const EVENT_TYPES = [
  "operations.incident.created",
  "operations.incident.updated",
  "operations.resource.created",
  "operations.resource.updated",
  "operations.incident.resource_assigned",
  "operations.incident.resource_removed",
  "operations.notification.requested",
  "operations.webhook.requested",
  "geospatial.layer.import.requested",
  "geospatial.open-data-export.requested",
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

const OPEN_DATA_SERVICE_ACTOR_ID = "00000000-0000-4000-8000-000000000000";

/** Builds the identifier-only envelope for a bounded GeoJSON export request. */
export function buildOpenDataExportRequestedEvent(
  tenantId: string,
  datasetId: string,
  exportId: string,
): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: "geospatial.open-data-export.requested",
    schemaVersion: 1,
    tenantId,
    actor: { type: "service", id: OPEN_DATA_SERVICE_ACTOR_ID },
    aggregate: { type: "open_data_export", id: exportId, version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    data: { datasetId, exportId },
  };
}

export function eventSubject(eventType: EventType): string {
  return `civitas.events.${eventType}`;
}

export const EVENT_STREAM = "CIVITAS_EVENTS";
export const EVENT_SUBJECT_PREFIX = "civitas.events";
export const DEAD_LETTER_PREFIX = "civitas.events.dlq";
