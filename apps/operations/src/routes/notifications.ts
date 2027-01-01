import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID } from "@civitas/db";
import {
  createNotificationTemplateRequestSchema,
  createWebhookEndpointRequestSchema,
  enqueueNotificationRequestSchema,
} from "@civitas/contracts";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  applyNotificationCallback,
  cancelNotificationDelivery,
  createNotificationTemplate,
  createWebhookEndpoint,
  enqueueNotification,
  listNotificationDeliveries,
  listNotificationTemplates,
  listWebhookDeliveries,
  listWebhookEndpoints,
  setWebhookEndpointActive,
} from "../notifications.ts";

export interface NotificationsRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  fieldEncryptionKeyBase64: string;
  notificationsGatewaySecret: string;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const callbackSchema = z.object({
  tenantId: z.string().uuid(),
  deliveryId: z.string().uuid(),
  status: z.enum(["sent", "bounced", "failed"]),
  reference: z.string().trim().max(200).optional(),
});
const webhookActiveSchema = z.object({ active: z.boolean() });

export function registerNotificationsRoutes(
  app: FastifyInstance,
  deps: NotificationsRouteDeps,
): void {
  app.post("/notifications/templates", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createNotificationTemplateRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createNotificationTemplate(deps.pool, context, body));
  });

  app.get("/notifications/templates", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listNotificationTemplates(deps.pool, context) });
  });

  app.post("/notifications/deliveries", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = enqueueNotificationRequestSchema.parse(request.body);
    return reply.code(201).send(await enqueueNotification(deps.pool, context, body));
  });

  app.get("/notifications/deliveries", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply
      .code(200)
      .send({ items: await listNotificationDeliveries(deps.pool, context) });
  });

  app.post("/notifications/deliveries/:id/cancel", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Delivery not found");
    return reply
      .code(200)
      .send(await cancelNotificationDelivery(deps.pool, context, parsed.data.id));
  });

  app.post("/notifications/callback", async (request, reply) => {
    if (!deps.notificationsGatewaySecret) {
      throw new ServiceUnavailableError(
        "Notification callbacks require NOTIFICATIONS_GATEWAY_SECRET on this deployment",
      );
    }
    const body = callbackSchema.parse(request.body);
    const expected = createHmac("sha256", deps.notificationsGatewaySecret)
      .update(`${body.tenantId}.${body.deliveryId}.${body.status}`)
      .digest("hex");
    const provided = request.headers["x-notification-signature"];
    const valid =
      typeof provided === "string" &&
      provided.length === expected.length &&
      timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
    if (!valid) throw new BadRequestError("Invalid notification signature");
    return reply.code(200).send(
      await applyNotificationCallback(
        deps.pool,
        body.tenantId,
        SYSTEM_ACTOR_ID,
        body.deliveryId,
        body.status,
        body.reference,
      ),
    );
  });

  app.post("/webhooks/endpoints", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    const body = createWebhookEndpointRequestSchema.parse(request.body);
    return reply.code(201).send(
      await createWebhookEndpoint(
        deps.pool,
        context,
        body,
        deps.fieldEncryptionKeyBase64,
      ),
    );
  });

  app.get("/webhooks/endpoints", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    return reply.code(200).send({ items: await listWebhookEndpoints(deps.pool, context) });
  });

  app.patch("/webhooks/endpoints/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Webhook endpoint not found");
    const body = webhookActiveSchema.parse(request.body);
    return reply
      .code(200)
      .send(
        await setWebhookEndpointActive(deps.pool, context, parsed.data.id, body.active),
      );
  });

  app.get("/webhooks/deliveries", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    return reply.code(200).send({ items: await listWebhookDeliveries(deps.pool, context) });
  });
}
