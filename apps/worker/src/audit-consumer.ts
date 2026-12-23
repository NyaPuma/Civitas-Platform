import type { Pool } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  EventEnvelope,
  RealtimeNotification,
  RealtimeTopic,
} from "@civitas/contracts";
import { endSpan, startChildSpan } from "@civitas/observability";
import type { WorkerLogger } from "./outbox-relay.ts";

export interface AuditConsumerDeps {
  auditPool: Pool;
  publishRealtime: (
    tenantId: string,
    notification: RealtimeNotification,
  ) => Promise<void>;
  logger: WorkerLogger;
}

/**
 * Public-map hint for located incident changes. The hint carries no payload
 * data; anonymous clients refetch the sanitized public projection, which
 * applies the visibility rule. A geometry removal also forwards (the pin
 * must disappear); resource assignments do not change the projection.
 */
export function publicMapNotificationFor(
  event: EventEnvelope,
): RealtimeNotification | null {
  if (
    event.eventType !== "operations.incident.created" &&
    event.eventType !== "operations.incident.updated"
  ) {
    return null;
  }
  const changedFields = event.data.changedFields;
  const geometryChanged =
    Array.isArray(changedFields) && changedFields.includes("geometry");
  if (event.data.located !== true && !geometryChanged) return null;
  return {
    topic: "public-map",
    eventId: event.eventId,
    eventType: event.eventType,
    schemaVersion: event.schemaVersion,
    resourceId: event.aggregate.id,
    resourceVersion: event.aggregate.version,
    occurredAt: event.occurredAt,
  };
}

export function realtimeTopicFor(eventType: string): RealtimeTopic {
  if (eventType.startsWith("operations.incident.")) return "operational-feed";
  if (eventType.startsWith("operations.resource.")) return "resources";
  if (eventType.startsWith("geospatial.support-point.")) return "support-points";
  if (eventType.startsWith("geospatial.territorial-assessment.")) {
    return "territorial";
  }
  if (eventType.startsWith("geospatial.")) return "geospatial-layers";
  if (eventType.startsWith("documents.")) return "documents";
  if (eventType.startsWith("participation.")) return "participation";
  return "admin";
}

/**
 * Idempotent audit projection. The inbox key is event_id, inserted in the
 * same transaction as the projection, so redelivery is a no-op. Returns true
 * when the event was newly projected.
 */
export async function projectEvent(
  deps: AuditConsumerDeps,
  event: EventEnvelope,
): Promise<boolean> {
  const span = startChildSpan("audit.project", event.traceparent, {
    "event.type": event.eventType,
  });
  try {
    const inserted = await withTenantTransaction(
      deps.auditPool,
      { tenantId: event.tenantId, actorId: event.actor.id },
      async (client) => {
        const result = await client.query(
          `INSERT INTO audit_events
             (event_id, tenant_id, event_type, actor_type, actor_id,
              aggregate_type, aggregate_id, aggregate_version, occurred_at,
              traceparent, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11)
           ON CONFLICT (event_id) DO NOTHING
           RETURNING id`,
          [
            event.eventId,
            event.tenantId,
            event.eventType,
            event.actor.type,
            event.actor.id,
            event.aggregate.type,
            event.aggregate.id,
            event.aggregate.version,
            event.occurredAt,
            event.traceparent ?? null,
            event,
          ],
        );
        return result.rowCount === 1;
      },
    );

    if (inserted) {
      try {
        await deps.publishRealtime(event.tenantId, {
          topic: realtimeTopicFor(event.eventType),
          eventId: event.eventId,
          eventType: event.eventType,
          schemaVersion: event.schemaVersion,
          resourceId: event.aggregate.id,
          resourceVersion: event.aggregate.version,
          occurredAt: event.occurredAt,
        });
        const publicNotification = publicMapNotificationFor(event);
        if (publicNotification) {
          await deps.publishRealtime(event.tenantId, publicNotification);
        }
      } catch (error) {
        // Realtime is an ephemeral hint channel; clients reconcile through the
        // API. The durable projection has already succeeded, so do not retry.
        deps.logger.warn(
          { err: error, eventId: event.eventId },
          "realtime notification failed; clients reconcile via API",
        );
      }
    }
    endSpan(span, { "audit.duplicate": inserted ? 0 : 1 });
    return inserted;
  } catch (error) {
    endSpan(span, {}, error);
    throw error;
  }
}
