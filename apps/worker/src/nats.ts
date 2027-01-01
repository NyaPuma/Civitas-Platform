import { createHash } from "node:crypto";
import {
  AckPolicy,
  DeliverPolicy,
  DiscardPolicy,
  RetentionPolicy,
  StorageType,
  connect,
  headers as natsHeaders,
  nanos,
  type Consumer,
  type ConsumerMessages,
  type JetStreamClient,
  type JetStreamManager,
  type JsMsg,
  type NatsConnection,
} from "nats";
import type { EventEnvelope } from "@civitas/contracts";
import {
  DEAD_LETTER_PREFIX,
  EVENT_STREAM,
  EVENT_SUBJECT_PREFIX,
  eventEnvelopeSchema,
  eventSubject,
} from "@civitas/contracts";
import type { AuditConsumerDeps } from "./audit-consumer.ts";
import { projectEvent } from "./audit-consumer.ts";

const AUDIT_DURABLE = "audit-projection";
const IMPORT_DURABLE = "geospatial-imports";
const TERRITORIAL_DURABLE = "territorial-analysis";
const TERRITORIAL_ANALYSIS_SUBJECT = `${EVENT_SUBJECT_PREFIX}.geospatial.territorial-assessment.analysis.requested`;
export const OPEN_DATA_EXPORT_DURABLE = "geospatial-open-data-exports";
export const OPEN_DATA_EXPORT_SUBJECT = `${EVENT_SUBJECT_PREFIX}.geospatial.open-data-export.requested`;
export const OPEN_DATA_EXPORT_MAX_DELIVERIES = 5;
export const NOTIFICATION_DURABLE = "operations-notifications";
export const NOTIFICATION_SUBJECT = `${EVENT_SUBJECT_PREFIX}.operations.notification.requested`;
export const WEBHOOK_DURABLE = "operations-webhooks";
export const WEBHOOK_SUBJECT = `${EVENT_SUBJECT_PREFIX}.operations.webhook.requested`;
const STREAM_MAX_AGE_NS = nanos(7 * 24 * 60 * 60 * 1000);

export async function connectNats(url: string): Promise<NatsConnection> {
  return connect({
    servers: url,
    name: "civitas-worker",
    reconnect: true,
    maxReconnectAttempts: -1,
  });
}

async function ensureConsumer(
  jsm: JetStreamManager,
  name: string,
  options: {
    filterSubject: string;
    ackWaitMs: number;
    maxAckPending?: number;
    maxDeliver?: number;
  },
): Promise<void> {
  try {
    await jsm.consumers.info(EVENT_STREAM, name);
  } catch {
    await jsm.consumers.add(EVENT_STREAM, {
      durable_name: name,
      ack_policy: AckPolicy.Explicit,
      max_deliver: options.maxDeliver ?? 5,
      ack_wait: nanos(options.ackWaitMs),
      filter_subject: options.filterSubject,
      deliver_policy: DeliverPolicy.All,
      ...(options.maxAckPending === undefined
        ? {}
        : { max_ack_pending: options.maxAckPending }),
    });
  }
}

export interface EventInfrastructure {
  js: JetStreamClient;
  auditConsumer: Consumer;
  importConsumer: Consumer;
  territorialConsumer: Consumer;
  exportConsumer: Consumer;
  notificationConsumer: Consumer;
  webhookConsumer: Consumer;
  /** Explicit alias for callers that use the resource name. */
  openDataExportConsumer: Consumer;
}

export async function ensureEventInfrastructure(
  nc: NatsConnection,
): Promise<EventInfrastructure> {
  const jsm = await nc.jetstreamManager();
  try {
    await jsm.streams.info(EVENT_STREAM);
  } catch {
    await jsm.streams.add({
      name: EVENT_STREAM,
      subjects: [`${EVENT_SUBJECT_PREFIX}.>`],
      retention: RetentionPolicy.Limits,
      storage: StorageType.File,
      max_age: STREAM_MAX_AGE_NS,
      discard: DiscardPolicy.Old,
    });
  }
  await ensureConsumer(jsm, AUDIT_DURABLE, {
    filterSubject: `${EVENT_SUBJECT_PREFIX}.>`,
    ackWaitMs: 30_000,
  });
  await ensureConsumer(jsm, IMPORT_DURABLE, {
    filterSubject: `${EVENT_SUBJECT_PREFIX}.geospatial.>`,
    ackWaitMs: 300_000,
    maxAckPending: 1,
  });
  // Dedicated identity and exact subject filter: territorial analyses never
  // flow through the import consumer, which ignores non-import events.
  await ensureConsumer(jsm, TERRITORIAL_DURABLE, {
    filterSubject: TERRITORIAL_ANALYSIS_SUBJECT,
    ackWaitMs: 60_000,
    maxAckPending: 1,
  });
  // Exports have their own durable and exact subject; import, audit and
  // territorial consumers retain their existing filters and behaviour.
  await ensureConsumer(jsm, OPEN_DATA_EXPORT_DURABLE, {
    filterSubject: OPEN_DATA_EXPORT_SUBJECT,
    ackWaitMs: 300_000,
    maxAckPending: 1,
    maxDeliver: OPEN_DATA_EXPORT_MAX_DELIVERIES,
  });
  await ensureConsumer(jsm, NOTIFICATION_DURABLE, {
    filterSubject: NOTIFICATION_SUBJECT,
    ackWaitMs: 60_000,
    maxDeliver: 5,
  });
  await ensureConsumer(jsm, WEBHOOK_DURABLE, {
    filterSubject: WEBHOOK_SUBJECT,
    ackWaitMs: 60_000,
    maxDeliver: 5,
  });
  const js = nc.jetstream();
  const exportConsumer = await js.consumers.get(
    EVENT_STREAM,
    OPEN_DATA_EXPORT_DURABLE,
  );
  return {
    js,
    auditConsumer: await js.consumers.get(EVENT_STREAM, AUDIT_DURABLE),
    importConsumer: await js.consumers.get(EVENT_STREAM, IMPORT_DURABLE),
    territorialConsumer: await js.consumers.get(
      EVENT_STREAM,
      TERRITORIAL_DURABLE,
    ),
    exportConsumer,
    notificationConsumer: await js.consumers.get(EVENT_STREAM, NOTIFICATION_DURABLE),
    webhookConsumer: await js.consumers.get(EVENT_STREAM, WEBHOOK_DURABLE),
    openDataExportConsumer: exportConsumer,
  };
}

export async function publishEvent(
  js: JetStreamClient,
  event: EventEnvelope,
): Promise<void> {
  const payload = new TextEncoder().encode(JSON.stringify(event));
  await js.publish(eventSubject(event.eventType), payload, {
    msgID: event.eventId,
  });
}

export interface DeadLetterMetadata {
  deliveryCount: number;
  reason: string;
}

/** Header values must stay ASCII, bounded and free of payload contents. */
function safeHeader(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, "?").slice(0, 200);
}

/**
 * Publishes the raw message to the DLQ with diagnostic metadata. The
 * deterministic message id makes duplicate publication safe under JetStream
 * deduplication. Callers must only ack the original after this resolves.
 */
export async function publishDeadLetter(
  js: JetStreamClient,
  originalSubject: string,
  raw: Uint8Array,
  metadata: DeadLetterMetadata,
): Promise<void> {
  let eventId: string | undefined;
  let tenantId: string | undefined;
  let aggregateId: string | undefined;
  try {
    const event = eventEnvelopeSchema.safeParse(
      JSON.parse(new TextDecoder().decode(raw)),
    );
    if (event.success) {
      eventId = event.data.eventId;
      tenantId = event.data.tenantId;
      aggregateId = event.data.aggregate.id;
    }
  } catch {
    // Malformed payloads still get a deterministic content-based id.
  }
  const messageId = eventId
    ? `dlq-${eventId}`
    : `dlq-${createHash("sha256").update(raw).digest("hex")}`;
  const headers = natsHeaders();
  headers.set("X-Original-Subject", originalSubject);
  headers.set("X-Delivery-Count", String(metadata.deliveryCount));
  headers.set("X-Failure-Reason", safeHeader(metadata.reason));
  if (tenantId) headers.set("X-Tenant-Id", tenantId);
  if (aggregateId) headers.set("X-Aggregate-Id", aggregateId);
  headers.set("X-Failed-At", new Date().toISOString());
  await js.publish(`${DEAD_LETTER_PREFIX}.${originalSubject}`, raw, {
    headers,
    msgID: messageId,
  });
}

export interface AuditLoopHandle {
  stop: () => Promise<void>;
}

export function startAuditConsumerLoop(options: {
  js: JetStreamClient;
  consumer: Consumer;
  deps: AuditConsumerDeps;
}): AuditLoopHandle {
  let stopped = false;
  let messages: ConsumerMessages | null = null;

  const handle = async (message: JsMsg): Promise<void> => {
    if (message.info.deliveryCount > 5) {
      try {
        await publishDeadLetter(options.js, message.subject, message.data, {
          deliveryCount: message.info.deliveryCount,
          reason: "audit delivery limit exceeded",
        });
        message.ack();
      } catch (error) {
        // Keep the message instead of silently dropping it.
        options.deps.logger.error(
          { err: error, subject: message.subject },
          "dead-letter publish failed; retrying",
        );
        message.nak(5_000);
      }
      return;
    }
    try {
      const event = JSON.parse(new TextDecoder().decode(message.data));
      await projectEvent(options.deps, event);
      message.ack();
    } catch (error) {
      options.deps.logger.error(
        { err: error, subject: message.subject },
        "event processing failed; retrying",
      );
      message.nak(1_000);
    }
  };

  const running = (async () => {
    while (!stopped) {
      try {
        messages = await options.consumer.consume({ max_messages: 100 });
        for await (const message of messages) {
          if (stopped) break;
          await handle(message);
        }
      } catch (error) {
        if (stopped) return;
        options.deps.logger.error({ err: error }, "consumer failed");
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  })();

  return {
    stop: async () => {
      stopped = true;
      await messages?.stop();
      await Promise.race([
        running,
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    },
  };
}
