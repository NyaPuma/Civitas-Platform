import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  isValidTopic,
  REALTIME_TOPICS,
  realtimeClientMessageSchema,
  realtimeEventMessageSchema,
  realtimeNotificationSchema,
  TOPIC_PERMISSIONS,
} from "../src/realtime.ts";

describe("realtime topics", () => {
  it("includes the anonymous public-map topic", () => {
    expect(REALTIME_TOPICS).toContain("public-map");
    expect(isValidTopic("public-map")).toBe(true);
  });

  it("requires no permission for public-map (host-scoped, hint only)", () => {
    expect(TOPIC_PERMISSIONS["public-map"]).toBeNull();
  });

  it("accepts public-map in client, event and notification messages", () => {
    expect(
      realtimeClientMessageSchema.parse({
        type: "subscribe",
        topic: "public-map",
      }).type,
    ).toBe("subscribe");
    const base = {
      topic: "public-map" as const,
      eventId: randomUUID(),
      eventType: "operations.incident.created",
      schemaVersion: 1,
      resourceId: randomUUID(),
      resourceVersion: 1,
      occurredAt: new Date().toISOString(),
    };
    expect(realtimeNotificationSchema.parse(base).topic).toBe("public-map");
    expect(
      realtimeEventMessageSchema.parse({ type: "event", ...base }).topic,
    ).toBe("public-map");
  });

  it("rejects unknown topics", () => {
    expect(isValidTopic("everything")).toBe(false);
    expect(() =>
      realtimeClientMessageSchema.parse({
        type: "subscribe",
        topic: "everything",
      }),
    ).toThrow();
  });
});
