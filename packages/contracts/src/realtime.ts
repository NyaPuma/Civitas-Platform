import { z } from "zod";
import type { Permission } from "./roles.ts";

export const REALTIME_TOPICS = [
  "operational-feed",
  "geospatial-layers",
  "support-points",
  "documents",
  "resources",
  "territorial",
  "participation",
  "admin",
  "public-map",
] as const;
export type RealtimeTopic = (typeof REALTIME_TOPICS)[number];

/**
 * Permission required per topic; `null` means none (public-map is reachable
 * by anonymous host-scoped connections and carries hints only - clients
 * refetch the sanitized public projection).
 */
export const TOPIC_PERMISSIONS: Record<RealtimeTopic, Permission | null> = {
  "operational-feed": "incidents:read",
  "geospatial-layers": "layers:read",
  "support-points": "support-points:read",
  documents: "documents:read",
  resources: "resources:read",
  territorial: "territorial:read",
  participation: "participation:read",
  admin: "admin:manage",
  "public-map": null,
};

export const realtimeClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("subscribe"), topic: z.enum(REALTIME_TOPICS) }),
  z.object({ type: z.literal("unsubscribe"), topic: z.enum(REALTIME_TOPICS) }),
  z.object({ type: z.literal("ping") }),
]);
export type RealtimeClientMessage = z.infer<typeof realtimeClientMessageSchema>;

export const realtimeEventMessageSchema = z.object({
  type: z.literal("event"),
  topic: z.enum(REALTIME_TOPICS),
  eventId: z.string().uuid(),
  eventType: z.string(),
  schemaVersion: z.number().int().positive(),
  resourceId: z.string().uuid(),
  resourceVersion: z.number().int().positive(),
  occurredAt: z.string(),
});
export type RealtimeEventMessage = z.infer<typeof realtimeEventMessageSchema>;

/**
 * Internal Redis Pub/Sub notification (worker -> gateway). It is a hint to
 * refetch, never authoritative data.
 */
export const realtimeNotificationSchema = z.object({
  topic: z.enum(REALTIME_TOPICS),
  eventId: z.string().uuid(),
  eventType: z.string().min(1).max(120),
  schemaVersion: z.number().int().positive(),
  resourceId: z.string().uuid(),
  resourceVersion: z.number().int().positive(),
  occurredAt: z.string(),
});
export type RealtimeNotification = z.infer<typeof realtimeNotificationSchema>;

export type RealtimeServerMessage =
  | { type: "ready"; tenantId: string; userId: string; anonymous?: boolean }
  | { type: "subscribed"; topic: RealtimeTopic }
  | { type: "unsubscribed"; topic: RealtimeTopic }
  | { type: "pong" }
  | { type: "error"; code: string; message: string }
  | { type: "session-expired" }
  | RealtimeEventMessage;

export function isValidTopic(value: unknown): value is RealtimeTopic {
  return (
    typeof value === "string" &&
    (REALTIME_TOPICS as readonly string[]).includes(value)
  );
}
