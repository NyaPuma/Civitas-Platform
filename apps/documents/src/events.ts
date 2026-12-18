import { randomUUID } from "node:crypto";
import type { EventEnvelope, EventType } from "@civitas/contracts";
import { currentTrace, formatTraceparent } from "@civitas/observability";

export type DocumentEventType = Extract<
  EventType,
  `documents.document.${string}`
>;

export function buildDocumentEvent(input: {
  eventType: DocumentEventType;
  tenantId: string;
  actorId: string;
  document: { id: string; category: string; sizeBytes?: number; public?: boolean };
  correlationId: string;
}): EventEnvelope {
  const trace = currentTrace();
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: { type: "user", id: input.actorId },
    aggregate: { type: "document", id: input.document.id, version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId,
    ...(trace ? { traceparent: formatTraceparent(trace) } : {}),
    data: {
      category: input.document.category,
      ...(input.document.sizeBytes === undefined
        ? {}
        : { sizeBytes: input.document.sizeBytes }),
      ...(input.document.public === undefined
        ? {}
        : { public: input.document.public }),
    },
  };
}
