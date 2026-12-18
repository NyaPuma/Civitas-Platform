import { randomUUID } from "node:crypto";
import type { EventEnvelope, EventType } from "@civitas/contracts";
import { currentTrace, formatTraceparent } from "@civitas/observability";

export function buildImportRequestedEvent(input: {
  tenantId: string;
  actorId: string;
  importJobId: string;
  layerId: string;
  correlationId: string;
}): EventEnvelope {
  const trace = currentTrace();
  return {
    eventId: randomUUID(),
    eventType: "geospatial.layer.import.requested",
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: { type: "user", id: input.actorId },
    aggregate: { type: "import_job", id: input.importJobId, version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId,
    ...(trace ? { traceparent: formatTraceparent(trace) } : {}),
    data: { importJobId: input.importJobId, layerId: input.layerId },
  };
}

export function buildTerritorialAssessmentEvent(input: {
  eventType: Extract<
    EventType,
    `geospatial.territorial-assessment.${string}`
  >;
  tenantId: string;
  actorId: string;
  assessment: { id: string; status: string; version: number };
  correlationId: string;
}): EventEnvelope {
  const trace = currentTrace();
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: { type: "user", id: input.actorId },
    aggregate: {
      type: "territorial_assessment",
      id: input.assessment.id,
      version: input.assessment.version,
    },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId,
    ...(trace ? { traceparent: formatTraceparent(trace) } : {}),
    data: { status: input.assessment.status },
  };
}

export function buildSupportPointEvent(input: {
  eventType: Extract<EventType, `geospatial.support-point.${string}`>;
  tenantId: string;
  actorId: string;
  supportPoint: { id: string; kind: string; active: boolean; version: number };
  correlationId: string;
}): EventEnvelope {
  const trace = currentTrace();
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: { type: "user", id: input.actorId },
    aggregate: {
      type: "support_point",
      id: input.supportPoint.id,
      version: input.supportPoint.version,
    },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId,
    ...(trace ? { traceparent: formatTraceparent(trace) } : {}),
    data: {
      kind: input.supportPoint.kind,
      active: input.supportPoint.active,
    },
  };
}
