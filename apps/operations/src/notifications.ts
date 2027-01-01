import { randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  CreateNotificationTemplateRequest,
  CreateWebhookEndpointRequest,
  EnqueueNotificationRequest,
  EventEnvelope,
  NotificationDelivery,
  WebhookEndpointCreated,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  decryptField,
  encryptField,
  NotFoundError,
  ServiceUnavailableError,
} from "@civitas/service-kit";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
function requireKey(keyBase64: string): string {
  if (!keyBase64) {
    throw new ServiceUnavailableError(
      "Webhook secrets require FIELD_ENCRYPTION_KEY_BASE64 on this deployment",
    );
  }
  return keyBase64;
}

function renderTemplate(text: string, payload: Record<string, unknown>): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) =>
    payload[key] === undefined || payload[key] === null ? "" : String(payload[key]),
  );
}

function notificationEvent(
  tenantId: string,
  actorId: string,
  deliveryId: string,
): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: "operations.notification.requested",
    schemaVersion: 1,
    tenantId,
    actor: { type: "user", id: actorId },
    aggregate: { type: "notification", id: deliveryId, version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    data: { deliveryId },
  };
}

function webhookEvent(
  tenantId: string,
  actorId: string,
  deliveryId: string,
): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: "operations.webhook.requested",
    schemaVersion: 1,
    tenantId,
    actor: { type: "user", id: actorId },
    aggregate: { type: "webhook_delivery", id: deliveryId, version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    data: { deliveryId },
  };
}

// ─── Templates ───────────────────────────────────────────────────────────────

export async function createNotificationTemplate(
  pool: Pool,
  context: TenantContext,
  input: CreateNotificationTemplateRequest,
): Promise<{ id: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO notification_templates (tenant_id, key, channel, locale, subject, body, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (tenant_id, key, channel, locale)
       DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body
       RETURNING id`,
      [
        context.tenantId,
        input.key,
        input.channel,
        input.locale,
        input.subject,
        input.body,
        context.userId,
      ],
    );
    return { id: result.rows[0]!.id };
  });
}

export async function listNotificationTemplates(
  pool: Pool,
  context: TenantContext,
): Promise<
  { id: string; key: string; channel: string; locale: string; subject: string; body: string }[]
> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      key: string;
      channel: string;
      locale: string;
      subject: string;
      body: string;
    }>(
      `SELECT id, key, channel, locale, subject, body
         FROM notification_templates WHERE tenant_id = $1 ORDER BY key, channel, locale`,
      [context.tenantId],
    );
    return result.rows;
  });
}

// ─── Enqueue (own tx or caller's tx) ─────────────────────────────────────────

export async function enqueueNotificationInClient(
  client: PoolClient,
  tenantId: string,
  actorId: string,
  input: EnqueueNotificationRequest,
): Promise<NotificationDelivery> {
  const template = await client.query<{ subject: string; body: string }>(
    `SELECT subject, body FROM notification_templates
      WHERE tenant_id = $1 AND key = $2 AND channel = $3
      ORDER BY CASE WHEN locale = $4 THEN 0 ELSE 1 END, locale
      LIMIT 1`,
    [tenantId, input.templateKey, input.channel, input.locale],
  );
  const found = template.rows[0];
  const subject = found ? renderTemplate(found.subject, input.payload) : input.templateKey;
  const body = found
    ? renderTemplate(found.body, input.payload)
    : String(input.payload.body ?? input.payload.message ?? "");
  const result = await client.query<{
    id: string;
    channel: NotificationDelivery["channel"];
    recipient: string;
    template_key: string;
    subject: string;
    status: NotificationDelivery["status"];
    attempts: number;
    last_error: string | null;
    gateway_ref: string | null;
    created_at: Date;
  }>(
    `INSERT INTO notification_deliveries
       (tenant_id, channel, recipient, template_key, locale, subject, body, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING id, channel, recipient, template_key, subject, status, attempts, last_error, gateway_ref, created_at`,
    [
      tenantId,
      input.channel,
      input.recipient,
      input.templateKey,
      input.locale,
      subject,
      body,
      JSON.stringify(input.payload),
    ],
  );
  const row = result.rows[0]!;
  await client.query(
    "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
    [
      tenantId,
      "operations.notification.requested",
      JSON.stringify(notificationEvent(tenantId, actorId, row.id)),
    ],
  );
  return {
    id: row.id,
    channel: row.channel,
    recipient: row.recipient,
    templateKey: row.template_key,
    subject: row.subject,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    gatewayRef: row.gateway_ref,
    createdAt: row.created_at.toISOString(),
  };
}

export async function enqueueNotification(
  pool: Pool,
  context: TenantContext,
  input: EnqueueNotificationRequest,
): Promise<NotificationDelivery> {
  return withTenantTransaction(pool, scope(context), (client) =>
    enqueueNotificationInClient(client, context.tenantId, context.userId, input),
  );
}

export async function listNotificationDeliveries(
  pool: Pool,
  context: TenantContext,
): Promise<NotificationDelivery[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      channel: NotificationDelivery["channel"];
      recipient: string;
      template_key: string;
      subject: string;
      status: NotificationDelivery["status"];
      attempts: number;
      last_error: string | null;
      gateway_ref: string | null;
      created_at: Date;
    }>(
      `SELECT id, channel, recipient, template_key, subject, status, attempts, last_error, gateway_ref, created_at
         FROM notification_deliveries
        WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      channel: row.channel,
      recipient: row.recipient,
      templateKey: row.template_key,
      subject: row.subject,
      status: row.status,
      attempts: row.attempts,
      lastError: row.last_error,
      gatewayRef: row.gateway_ref,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function cancelNotificationDelivery(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<{ id: string; status: string }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; status: string }>(
      `UPDATE notification_deliveries SET status = 'cancelled', updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status = 'queued'
        RETURNING id, status`,
      [context.tenantId, id],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Delivery not found or no longer queued");
    return row;
  });
}

export async function applyNotificationCallback(
  pool: Pool,
  tenantId: string,
  actorId: string,
  deliveryId: string,
  status: "sent" | "bounced" | "failed",
  reference?: string,
): Promise<{ id: string; status: string }> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId },
    async (client) => {
      const result = await client.query<{ id: string; status: string }>(
        `UPDATE notification_deliveries
            SET status = $3, gateway_ref = COALESCE($4, gateway_ref), updated_at = now()
          WHERE tenant_id = $1 AND id = $2 AND status IN ('queued', 'sending')
          RETURNING id, status`,
        [tenantId, deliveryId, status, reference ?? null],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Delivery not found");
      return row;
    },
  );
}

// ─── Webhooks ────────────────────────────────────────────────────────────────

export async function createWebhookEndpoint(
  pool: Pool,
  context: TenantContext,
  input: CreateWebhookEndpointRequest,
  keyBase64: string,
): Promise<WebhookEndpointCreated> {
  const key = requireKey(keyBase64);
  const secret = randomBytes(32).toString("hex");
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; url: string; events: string[]; active: boolean }>(
      `INSERT INTO webhook_endpoints (tenant_id, url, secret_enc, events, description, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, url, events, active`,
      [
        context.tenantId,
        input.url,
        encryptField(secret, key),
        JSON.stringify(input.events),
        input.description ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      url: row.url,
      events: row.events,
      secret,
      active: row.active,
    };
  });
}

export async function listWebhookEndpoints(
  pool: Pool,
  context: TenantContext,
): Promise<{ id: string; url: string; events: string[]; active: boolean }[]> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      url: string;
      events: string[];
      active: boolean;
    }>(
      `SELECT id, url, events, active FROM webhook_endpoints
        WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [context.tenantId],
    );
    return result.rows;
  });
}

export async function setWebhookEndpointActive(
  pool: Pool,
  context: TenantContext,
  id: string,
  active: boolean,
): Promise<{ id: string; active: boolean }> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{ id: string; active: boolean }>(
      `UPDATE webhook_endpoints SET active = $3
        WHERE tenant_id = $1 AND id = $2 RETURNING id, active`,
      [context.tenantId, id, active],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Webhook endpoint not found");
    return row;
  });
}

export async function enqueueWebhookDeliveriesInClient(
  client: PoolClient,
  tenantId: string,
  actorId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<string[]> {
  const endpoints = await client.query<{ id: string }>(
    `SELECT id FROM webhook_endpoints
      WHERE tenant_id = $1 AND active
        AND (events @> $2::jsonb OR events @> '["*"]'::jsonb)
      ORDER BY id`,
    [tenantId, JSON.stringify([eventType])],
  );
  const deliveryIds: string[] = [];
  for (const endpoint of endpoints.rows) {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO webhook_deliveries (tenant_id, endpoint_id, event_type, payload)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [tenantId, endpoint.id, eventType, JSON.stringify(payload)],
    );
    const deliveryId = inserted.rows[0]!.id;
    deliveryIds.push(deliveryId);
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [
        tenantId,
        "operations.webhook.requested",
        JSON.stringify(webhookEvent(tenantId, actorId, deliveryId)),
      ],
    );
  }
  return deliveryIds;
}

export async function listWebhookDeliveries(
  pool: Pool,
  context: TenantContext,
): Promise<
  {
    id: string;
    endpointId: string;
    eventType: string;
    status: string;
    attempts: number;
    responseCode: number | null;
    lastError: string | null;
    createdAt: string;
  }[]
> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<{
      id: string;
      endpoint_id: string;
      event_type: string;
      status: string;
      attempts: number;
      response_code: number | null;
      last_error: string | null;
      created_at: Date;
    }>(
      `SELECT id, endpoint_id, event_type, status, attempts, response_code, last_error, created_at
         FROM webhook_deliveries WHERE tenant_id = $1
        ORDER BY created_at DESC, id DESC LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      endpointId: row.endpoint_id,
      eventType: row.event_type,
      status: row.status,
      attempts: row.attempts,
      responseCode: row.response_code,
      lastError: row.last_error,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export function decryptWebhookSecret(secretEnc: string, keyBase64: string): string {
  return decryptField(secretEnc, requireKey(keyBase64));
}
