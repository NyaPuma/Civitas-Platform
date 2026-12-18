import { randomUUID } from "node:crypto";
import type { EventEnvelope, EventType, Incident } from "@civitas/contracts";
import { currentTrace, formatTraceparent } from "@civitas/observability";

export type IncidentEventType = Extract<
  EventType,
  `operations.incident.${string}`
>;

export interface IncidentEventInput {
  eventType: IncidentEventType;
  tenantId: string;
  actorId: string;
  incident: Incident;
  correlationId: string;
  changedFields?: string[];
}

export function buildIncidentEvent(input: IncidentEventInput): EventEnvelope {
  const trace = currentTrace();
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: { type: "user", id: input.actorId },
    aggregate: {
      type: "incident",
      id: input.incident.id,
      version: input.incident.version,
    },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId,
    ...(trace ? { traceparent: formatTraceparent(trace) } : {}),
    data: {
      status: input.incident.status,
      severity: input.incident.severity,
      ...(input.changedFields ? { changedFields: input.changedFields } : {}),
    },
  };
}
