import { randomUUID } from "node:crypto";
import type { PoolClient } from "@civitas/db";
import type { EventEnvelope, EventType } from "@civitas/contracts";
import { currentTrace, formatTraceparent } from "@civitas/observability";
import { SYSTEM_ACTOR_ID } from "@civitas/db";

export type ParticipationEventType = Extract<EventType, `participation.${string}`>;

/**
 * Builds the canonical envelope every service publishes through the outbox.
 * `data` must stay identifiers/outcome level: no proposal or motion text, no
 * internal notes, no ballot or voter data ever travels in an event.
 */
export function buildParticipationEvent(input: {
  eventType: ParticipationEventType;
  tenantId: string;
  actorId: string;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion?: number;
  correlationId?: string;
  data: Record<string, unknown>;
}): EventEnvelope {
  const trace = currentTrace();
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: {
      type: input.actorId === SYSTEM_ACTOR_ID ? "service" : "user",
      id: input.actorId,
    },
    aggregate: {
      type: input.aggregateType,
      id: input.aggregateId,
      version: input.aggregateVersion ?? 1,
    },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId ?? randomUUID(),
    ...(trace ? { traceparent: formatTraceparent(trace) } : {}),
    data: input.data,
  };
}

/** Inserts the envelope in the caller's transaction (exactly one outbox row). */
export async function insertParticipationEvent(
  client: PoolClient,
  event: EventEnvelope,
): Promise<void> {
  await client.query(
    "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
    [event.tenantId, event.eventType, event],
  );
}
