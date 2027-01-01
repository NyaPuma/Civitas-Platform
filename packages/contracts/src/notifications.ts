import { z } from "zod";

export const NOTIFICATION_CHANNELS = ["email", "sms", "push", "whatsapp"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const createNotificationTemplateRequestSchema = z.object({
  key: z.string().trim().min(2).max(120),
  channel: z.enum(NOTIFICATION_CHANNELS),
  locale: z.string().trim().min(2).max(20).default("pt-PT"),
  subject: z.string().trim().max(300).default(""),
  body: z.string().trim().min(1).max(10000),
});
export type CreateNotificationTemplateRequest = z.infer<
  typeof createNotificationTemplateRequestSchema
>;

export const enqueueNotificationRequestSchema = z.object({
  channel: z.enum(NOTIFICATION_CHANNELS),
  recipient: z.string().trim().min(3).max(254),
  templateKey: z.string().trim().min(2).max(120),
  locale: z.string().trim().min(2).max(20).default("pt-PT"),
  payload: z.record(z.string(), z.unknown()).default({}),
});
export type EnqueueNotificationRequest = z.infer<
  typeof enqueueNotificationRequestSchema
>;

export const notificationDeliverySchema = z.object({
  id: z.string().uuid(),
  channel: z.enum(NOTIFICATION_CHANNELS),
  recipient: z.string(),
  templateKey: z.string(),
  subject: z.string(),
  status: z.enum(["queued", "sending", "sent", "failed", "bounced", "cancelled"]),
  attempts: z.number(),
  lastError: z.string().nullable(),
  gatewayRef: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationDelivery = z.infer<typeof notificationDeliverySchema>;

export const createWebhookEndpointRequestSchema = z.object({
  url: z.string().url().max(1000),
  events: z.array(z.string().trim().min(1).max(120)).min(1).max(50),
  description: z.string().trim().max(300).optional(),
});
export type CreateWebhookEndpointRequest = z.infer<
  typeof createWebhookEndpointRequestSchema
>;

export const webhookEndpointCreatedSchema = z.object({
  id: z.string().uuid(),
  url: z.string(),
  events: z.array(z.string()),
  secret: z.string(),
  active: z.boolean(),
});
export type WebhookEndpointCreated = z.infer<typeof webhookEndpointCreatedSchema>;

export const notificationCallbackSchema = z.object({
  deliveryId: z.string().uuid(),
  status: z.enum(["sent", "bounced", "failed"]),
  reference: z.string().trim().max(200).optional(),
});
export type NotificationCallback = z.infer<typeof notificationCallbackSchema>;
