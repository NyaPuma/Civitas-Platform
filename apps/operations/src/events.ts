import { randomUUID } from "node:crypto";
import type {
  EventEnvelope,
  EventType,
  Incident,
  Resource,
} from "@civitas/contracts";
import { currentTrace, formatTraceparent } from "@civitas/observability";

export type IncidentEventType = Extract<
  EventType,
  `operations.incident.${string}`
>;

export type ResourceEventType = Extract<
  EventType,
  `operations.resource.${string}`
>;

export interface IncidentEventInput {
  eventType: IncidentEventType;
  tenantId: string;
  actorId: string;
  incident: Incident;
  correlationId: string;
  changedFields?: string[];
  resourceId?: string;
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
      // Lets the worker forward a public-map hint only for located incidents.
      located: input.incident.geometry !== null,
      ...(input.changedFields ? { changedFields: input.changedFields } : {}),
      ...(input.resourceId ? { resourceId: input.resourceId } : {}),
    },
  };
}

export interface ResourceEventInput {
  eventType: ResourceEventType;
  tenantId: string;
  actorId: string;
  resource: Resource;
  correlationId: string;
  changedFields?: string[];
}

export function buildResourceEvent(input: ResourceEventInput): EventEnvelope {
  const trace = currentTrace();
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: { type: "user", id: input.actorId },
    aggregate: {
      type: "resource",
      id: input.resource.id,
      version: input.resource.version,
    },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId,
    ...(trace ? { traceparent: formatTraceparent(trace) } : {}),
    data: {
      status: input.resource.status,
      kind: input.resource.kind,
      ...(input.changedFields ? { changedFields: input.changedFields } : {}),
    },
  };
}
