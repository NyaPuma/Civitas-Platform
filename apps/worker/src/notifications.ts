import { createHmac } from "node:crypto";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type { EventEnvelope } from "@civitas/contracts";
import { eventEnvelopeSchema } from "@civitas/contracts";
import { decryptField } from "@civitas/service-kit";
import type { Consumer, JsMsg } from "nats";
import type { WorkerLogger } from "./outbox-relay.ts";

export type NotificationProcessResult = "sent" | "skipped" | "retry" | "failed";
export type WebhookProcessResult = "delivered" | "skipped" | "retry" | "failed";

export interface NotificationGatewayDeps {
  gatewayUrl?: string;
  gatewaySecret?: string;
  fetchFn?: typeof fetch;
}

export interface WebhookDeliveryDeps {
  fieldEncryptionKeyBase64?: string;
  fetchFn?: typeof fetch;
}

const MAX_ATTEMPTS = 3;

function scope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

export async function processNotificationDelivery(
  pool: Pool,
  tenantId: string,
  deliveryId: string,
  deps: NotificationGatewayDeps,
  logger?: WorkerLogger,
): Promise<NotificationProcessResult> {
  if (!deps.gatewayUrl) {
    logger?.warn({ deliveryId }, "notification gateway not configured; delivery left queued");
    return "skipped";
  }
  const delivery = await withTenantTransaction(pool, scope(tenantId), async (client) => {
    const found = await client.query<{
      id: string;
      channel: string;
      recipient: string;
      template_key: string;
      locale: string;
      subject: string;
      body: string;
      payload: Record<string, unknown>;
      status: string;
      attempts: number;
    }>(
      `SELECT id, channel, recipient, template_key, locale, subject, body, payload, status, attempts
         FROM notification_deliveries
        WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [tenantId, deliveryId],
    );
    const row = found.rows[0];
    if (!row || row.status !== "queued") return null;
    await client.query(
      `UPDATE notification_deliveries SET status = 'sending', attempts = attempts + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, deliveryId],
    );
    return row;
  });
  if (!delivery) return "skipped";

  const doFetch = deps.fetchFn ?? fetch;
  const signature = deps.gatewaySecret
    ? createHmac("sha256", deps.gatewaySecret)
        .update(`${delivery.id}.${delivery.channel}.${delivery.recipient}`)
        .digest("hex")
    : null;
  let outcome: { ok: boolean; reference: string | null; error: string };
  try {
    const response = await doFetch(deps.gatewayUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(signature ? { "x-notification-signature": signature } : {}),
      },
      body: JSON.stringify({
        id: delivery.id,
        channel: delivery.channel,
        recipient: delivery.recipient,
        templateKey: delivery.template_key,
        locale: delivery.locale,
        subject: delivery.subject,
        body: delivery.body,
        payload: delivery.payload,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const text = await response.text();
      let reference: string | null = null;
      try {
        const parsed = JSON.parse(text) as { reference?: unknown };
        reference = typeof parsed.reference === "string" ? parsed.reference : null;
      } catch {
        reference = null;
      }
      outcome = { ok: true, reference, error: "" };
    } else {
      outcome = { ok: false, reference: null, error: `gateway_${response.status}` };
    }
  } catch {
    outcome = { ok: false, reference: null, error: "gateway_unreachable" };
  }

  const attempts = delivery.attempts + 1;
  const finalStatus = outcome.ok ? "sent" : attempts >= MAX_ATTEMPTS ? "failed" : "queued";
  await withTenantTransaction(pool, scope(tenantId), async (client) => {
    await client.query(
      `UPDATE notification_deliveries
          SET status = $3, last_error = $4, gateway_ref = $5, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status = 'sending'`,
      [tenantId, deliveryId, finalStatus, outcome.ok ? null : outcome.error, outcome.reference],
    );
  });
  if (outcome.ok) return "sent";
  return attempts >= MAX_ATTEMPTS ? "failed" : "retry";
}

export async function processWebhookDelivery(
  pool: Pool,
  tenantId: string,
  deliveryId: string,
  deps: WebhookDeliveryDeps,
  logger?: WorkerLogger,
): Promise<WebhookProcessResult> {
  const loaded = await withTenantTransaction(pool, scope(tenantId), async (client) => {
    const found = await client.query<{
      id: string;
      endpoint_id: string;
      event_type: string;
      payload: Record<string, unknown>;
      status: string;
      attempts: number;
      url: string;
      secret_enc: string;
      active: boolean;
    }>(
      `SELECT d.id, d.endpoint_id, d.event_type, d.payload, d.status, d.attempts,
              e.url, e.secret_enc, e.active
         FROM webhook_deliveries d
         JOIN webhook_endpoints e ON e.id = d.endpoint_id AND e.tenant_id = d.tenant_id
        WHERE d.tenant_id = $1 AND d.id = $2 FOR UPDATE OF d`,
      [tenantId, deliveryId],
    );
    const row = found.rows[0];
    if (!row || row.status !== "queued" || !row.active) return null;
    await client.query(
      `UPDATE webhook_deliveries SET status = 'sending', attempts = attempts + 1, updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, deliveryId],
    );
    return row;
  });
  if (!loaded) return "skipped";

  if (!deps.fieldEncryptionKeyBase64) {
    logger?.error({ deliveryId }, "webhook secret key not configured");
    await withTenantTransaction(pool, scope(tenantId), async (client) => {
      await client.query(
        `UPDATE webhook_deliveries SET status = 'failed', last_error = 'encryption_not_configured', updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [tenantId, deliveryId],
      );
    });
    return "failed";
  }
  const secret = decryptField(loaded.secret_enc, deps.fieldEncryptionKeyBase64);
  const body = JSON.stringify({
    deliveryId: loaded.id,
    eventType: loaded.event_type,
    payload: loaded.payload,
  });
  const signature = createHmac("sha256", secret)
    .update(`${loaded.event_type}.${body}`)
    .digest("hex");

  const doFetch = deps.fetchFn ?? fetch;
  let responseStatus = 0;
  let error: string | null = null;
  try {
    const response = await doFetch(loaded.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-webhook-event": loaded.event_type,
        "x-webhook-signature": signature,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    responseStatus = response.status;
    if (!response.ok) error = `http_${response.status}`;
  } catch {
    error = "unreachable";
  }

  const attempts = loaded.attempts + 1;
  const ok = error === null;
  const finalStatus = ok ? "delivered" : attempts >= MAX_ATTEMPTS ? "failed" : "queued";
  await withTenantTransaction(pool, scope(tenantId), async (client) => {
    await client.query(
      `UPDATE webhook_deliveries
          SET status = $3, response_code = $4, last_error = $5, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status = 'sending'`,
      [tenantId, deliveryId, finalStatus, responseStatus || null, error],
    );
  });
  if (ok) return "delivered";
  return attempts >= MAX_ATTEMPTS ? "failed" : "retry";
}

async function handleMessage(
  message: JsMsg,
  pool: Pool,
  kind: "notification" | "webhook",
  deps: NotificationGatewayDeps & WebhookDeliveryDeps,
  logger: WorkerLogger,
): Promise<void> {
  let event: EventEnvelope;
  try {
    event = eventEnvelopeSchema.parse(JSON.parse(new TextDecoder().decode(message.data)));
  } catch {
    logger.warn({ kind }, "notification/webhook consumer received an invalid envelope; terminating");
    message.term();
    return;
  }
  const deliveryId = (event.data as { deliveryId?: unknown }).deliveryId;
  if (typeof deliveryId !== "string") {
    message.term();
    return;
  }
  try {
    const result =
      kind === "notification"
        ? await processNotificationDelivery(pool, event.tenantId, deliveryId, deps, logger)
        : await processWebhookDelivery(pool, event.tenantId, deliveryId, deps, logger);
    if (result === "retry") {
      message.nak();
    } else {
      message.ack();
    }
  } catch (error) {
    logger.error({ err: error, deliveryId }, "notification/webhook delivery failed; will redeliver");
    message.nak();
  }
}

export interface NotificationLoopHandle {
  stop: () => Promise<void>;
}

export function startNotificationConsumerLoop(options: {
  consumer: Consumer;
  pool: Pool;
  deps: NotificationGatewayDeps & WebhookDeliveryDeps;
  logger: WorkerLogger;
}): NotificationLoopHandle {
  let stopped = false;
  const running = (async () => {
    while (!stopped) {
      try {
        const messages = await options.consumer.fetch({ max_messages: 1, expires: 2_000 });
        for await (const message of messages) {
          if (stopped) break;
          await handleMessage(message, options.pool, "notification", options.deps, options.logger);
        }
      } catch (error) {
        if (stopped) return;
        options.logger.error({ err: error }, "notification consumer fetch failed");
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  })();
  return {
    stop: async () => {
      stopped = true;
      await Promise.race([
        running,
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    },
  };
}

export function startWebhookConsumerLoop(options: {
  consumer: Consumer;
  pool: Pool;
  deps: NotificationGatewayDeps & WebhookDeliveryDeps;
  logger: WorkerLogger;
}): NotificationLoopHandle {
  let stopped = false;
  const running = (async () => {
    while (!stopped) {
      try {
        const messages = await options.consumer.fetch({ max_messages: 1, expires: 2_000 });
        for await (const message of messages) {
          if (stopped) break;
          await handleMessage(message, options.pool, "webhook", options.deps, options.logger);
        }
      } catch (error) {
        if (stopped) return;
        options.logger.error({ err: error }, "webhook consumer fetch failed");
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  })();
  return {
    stop: async () => {
      stopped = true;
      await Promise.race([
        running,
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    },
  };
}
