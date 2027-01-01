import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { createPool, withTenantTransaction } from "@civitas/db";
import { encryptField } from "@civitas/service-kit";
import {
  processNotificationDelivery,
  processWebhookDelivery,
} from "../../src/notifications.ts";
import {
  integrationEnabled,
  migrateWorkerTestDatabases,
  operationsMigrationUrl,
} from "../helpers.ts";

const operationsUrl = process.env.TEST_OPERATIONS_DATABASE_URL;
const FIELD_KEY = Buffer.alloc(32, 5).toString("base64");

describe.skipIf(!integrationEnabled || !operationsUrl)("notification and webhook delivery", () => {
  let pool: ReturnType<typeof createPool>;
  const tenantId = "11111111-1111-4111-8111-111111111111";
  const actorId = "22222222-2222-4222-8222-222222222222";

  beforeAll(async () => {
    await migrateWorkerTestDatabases();
    pool = createPool({
      connectionString: operationsUrl!,
      applicationName: "civitas-worker-test-notifications",
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    const client = new pg.Client({ connectionString: operationsMigrationUrl });
    await client.connect();
    try {
      await client.query(
        "TRUNCATE TABLE webhook_deliveries, webhook_endpoints, notification_deliveries CASCADE",
      );
    } finally {
      await client.end();
    }
  });

  async function insertDelivery(): Promise<string> {
    return withTenantTransaction(pool, { tenantId, actorId }, async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO notification_deliveries
           (tenant_id, channel, recipient, template_key, subject, body, payload)
         VALUES ($1,'email','maria@example.test','greeting','Hello','Body text','{}'::jsonb)
         RETURNING id`,
        [tenantId],
      );
      return result.rows[0]!.id;
    });
  }

  it("sends via the configured gateway and records the reference", async () => {
    const deliveryId = await insertDelivery();
    const calls: { url: string; signature: unknown }[] = [];
    const fetchFn = (async (url: string, init: { headers: Record<string, string> }) => {
      calls.push({ url: String(url), signature: init.headers["x-notification-signature"] });
      return { ok: true, status: 200, text: async () => '{"reference":"gw-42"}' };
    }) as unknown as typeof fetch;

    const result = await processNotificationDelivery(pool, tenantId, deliveryId, {
      gatewayUrl: "https://gateway.test/send",
      gatewaySecret: "s3cr3t",
      fetchFn,
    });
    expect(result).toBe("sent");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.signature).toBe(
      createHmac("sha256", "s3cr3t").update(`${deliveryId}.email.maria@example.test`).digest("hex"),
    );

    const row = await withTenantTransaction(pool, { tenantId, actorId }, async (client) => {
      const found = await client.query<{ status: string; gateway_ref: string | null; attempts: number }>(
        `SELECT status, gateway_ref, attempts FROM notification_deliveries WHERE tenant_id = $1 AND id = $2`,
        [tenantId, deliveryId],
      );
      return found.rows[0]!;
    });
    expect(row.status).toBe("sent");
    expect(row.gateway_ref).toBe("gw-42");
    expect(row.attempts).toBe(1);
  });

  it("retries bounded times and then fails permanently", async () => {
    const deliveryId = await insertDelivery();
    const fetchFn = (async () => ({
      ok: false,
      status: 502,
      text: async () => "",
    })) as unknown as typeof fetch;
    const deps = { gatewayUrl: "https://gateway.test/send", fetchFn };

    expect(await processNotificationDelivery(pool, tenantId, deliveryId, deps)).toBe("retry");
    expect(await processNotificationDelivery(pool, tenantId, deliveryId, deps)).toBe("retry");
    expect(await processNotificationDelivery(pool, tenantId, deliveryId, deps)).toBe("failed");
    expect(await processNotificationDelivery(pool, tenantId, deliveryId, deps)).toBe("skipped");
  });

  it("leaves deliveries queued when no gateway is configured", async () => {
    const deliveryId = await insertDelivery();
    expect(await processNotificationDelivery(pool, tenantId, deliveryId, {})).toBe("skipped");
  });

  it("delivers webhooks with an HMAC signature over event and body", async () => {
    const secret = "whsec-test";
    const { endpointId, deliveryId } = await withTenantTransaction(
      pool,
      { tenantId, actorId },
      async (client) => {
        const endpoint = await client.query<{ id: string }>(
          `INSERT INTO webhook_endpoints (tenant_id, url, secret_enc, events, created_by)
           VALUES ($1,'https://hooks.test/events',$2,$3::jsonb,$4) RETURNING id`,
          [tenantId, encryptField(secret, FIELD_KEY), JSON.stringify(["payment.paid"]), actorId],
        );
        const delivery = await client.query<{ id: string }>(
          `INSERT INTO webhook_deliveries (tenant_id, endpoint_id, event_type, payload)
           VALUES ($1,$2,'payment.paid',$3::jsonb) RETURNING id`,
          [tenantId, endpoint.rows[0]!.id, JSON.stringify({ reference: "123456789" })],
        );
        return { endpointId: endpoint.rows[0]!.id, deliveryId: delivery.rows[0]!.id };
      },
    );
    expect(endpointId).toBeTruthy();

    let seenBody = "";
    let seenSignature: unknown = null;
    const fetchFn = (async (_url: string, init: { body: string; headers: Record<string, string> }) => {
      seenBody = init.body;
      seenSignature = init.headers["x-webhook-signature"];
      return { ok: true, status: 204, text: async () => "" };
    }) as unknown as typeof fetch;

    const result = await processWebhookDelivery(pool, tenantId, deliveryId, {
      fieldEncryptionKeyBase64: FIELD_KEY,
      fetchFn,
    });
    expect(result).toBe("delivered");
    expect(seenSignature).toBe(
      createHmac("sha256", secret).update(`payment.paid.${seenBody}`).digest("hex"),
    );
  });
});
