import {
  AckPolicy,
  DeliverPolicy,
  DiscardPolicy,
  RetentionPolicy,
  StorageType,
  connect,
  nanos,
  type Consumer,
  type JetStreamClient,
  type NatsConnection,
} from "nats";
import type { EventEnvelope } from "@civitas/contracts";
import {
  DEAD_LETTER_PREFIX,
  EVENT_STREAM,
  EVENT_SUBJECT_PREFIX,
  eventSubject,
} from "@civitas/contracts";
import type { AuditConsumerDeps } from "./audit-consumer.ts";
import { projectEvent } from "./audit-consumer.ts";

const DURABLE_CONSUMER = "audit-projection";
const STREAM_MAX_AGE_NS = nanos(7 * 24 * 60 * 60 * 1000);

export async function connectNats(url: string): Promise<NatsConnection> {
  return connect({
    servers: url,
    name: "civitas-worker",
    reconnect: true,
    maxReconnectAttempts: -1,
  });
}

export async function ensureEventInfrastructure(
  nc: NatsConnection,
): Promise<{ js: JetStreamClient; consumer: Consumer }> {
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
  try {
    await jsm.consumers.info(EVENT_STREAM, DURABLE_CONSUMER);
  } catch {
    await jsm.consumers.add(EVENT_STREAM, {
      durable_name: DURABLE_CONSUMER,
      ack_policy: AckPolicy.Explicit,
      max_deliver: 5,
      ack_wait: nanos(30_000),
      filter_subject: `${EVENT_SUBJECT_PREFIX}.>`,
      deliver_policy: DeliverPolicy.All,
    });
  }
  const js = nc.jetstream();
  const consumer = await js.consumers.get(EVENT_STREAM, DURABLE_CONSUMER);
  return { js, consumer };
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

export async function publishDeadLetter(
  js: JetStreamClient,
  originalSubject: string,
  raw: Uint8Array,
): Promise<void> {
  await js.publish(`${DEAD_LETTER_PREFIX}.${originalSubject}`, raw);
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
  const running = (async () => {
    while (!stopped) {
      try {
        const messages = await options.consumer.fetch({
          max_messages: 10,
          expires: 2_000,
        });
        for await (const message of messages) {
          if (message.info.deliveryCount > 5) {
            await publishDeadLetter(
              options.js,
              message.subject,
              message.data,
            ).catch((error: unknown) => {
              options.deps.logger.error(
                { err: error, subject: message.subject },
                "dead-letter publish failed",
              );
            });
            message.ack();
            continue;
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
        }
      } catch (error) {
        if (stopped) return;
        options.deps.logger.error({ err: error }, "consumer fetch failed");
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  })();

  return {
    stop: async () => {
      stopped = true;
      // fetch() has a bounded expiry, so the loop exits shortly after stop.
      await Promise.race([
        running,
        new Promise((resolve) => setTimeout(resolve, 3_000)),
      ]);
    },
  };
}
