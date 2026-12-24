import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { EventEnvelope } from "@civitas/contracts";
import {
  publicMapNotificationFor,
  realtimeTopicFor,
} from "../../src/audit-consumer.ts";

function incidentEvent(
  overrides: Partial<EventEnvelope> = {},
): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: "operations.incident.created",
    schemaVersion: 1,
    tenantId: randomUUID(),
    actor: { type: "user", id: randomUUID() },
    aggregate: { type: "incident", id: randomUUID(), version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    data: { status: "reported", severity: "medium", located: true },
    ...overrides,
  };
}

describe("realtime topic mapping", () => {
  it("maps operational events to the operational feed", () => {
    expect(realtimeTopicFor("operations.incident.created")).toBe("operational-feed");
    expect(realtimeTopicFor("operations.incident.updated")).toBe("operational-feed");
  });

  it("maps other events to the admin topic", () => {
    expect(realtimeTopicFor("unknown.event")).toBe("admin");
  });

  it("maps resource events to the resources topic", () => {
    expect(realtimeTopicFor("operations.resource.created")).toBe("resources");
    expect(realtimeTopicFor("operations.resource.updated")).toBe("resources");
  });

  it("maps support-point and document events to their rooms", () => {
    expect(realtimeTopicFor("geospatial.support-point.created")).toBe("support-points");
    expect(realtimeTopicFor("geospatial.support-point.updated")).toBe("support-points");
    expect(realtimeTopicFor("documents.document.uploaded")).toBe("documents");
    expect(realtimeTopicFor("documents.document.deleted")).toBe("documents");
  });

  it("maps geospatial events to the layer topic", () => {
    expect(realtimeTopicFor("geospatial.layer.import.requested")).toBe(
      "geospatial-layers",
    );
  });

  it("forwards located incident hints to the public-map topic", () => {
    const event = incidentEvent();
    expect(publicMapNotificationFor(event)).toMatchObject({
      topic: "public-map",
      eventId: event.eventId,
      eventType: event.eventType,
      resourceId: event.aggregate.id,
      resourceVersion: event.aggregate.version,
      occurredAt: event.occurredAt,
    });
    const updated = incidentEvent({
      eventType: "operations.incident.updated",
      data: {
        status: "resolved",
        severity: "high",
        located: true,
        changedFields: ["status"],
      },
    });
    expect(publicMapNotificationFor(updated)?.topic).toBe("public-map");
  });

  it("does not forward unlocated incidents to the public-map topic", () => {
    expect(
      publicMapNotificationFor(
        incidentEvent({
          data: { status: "reported", severity: "low", located: false },
        }),
      ),
    ).toBeNull();
    // Events written before location was recorded carry no flag: fail closed.
    expect(
      publicMapNotificationFor(
        incidentEvent({ data: { status: "reported", severity: "low" } }),
      ),
    ).toBeNull();
  });

  it("forwards a geometry removal so the stale pin can disappear", () => {
    const event = incidentEvent({
      eventType: "operations.incident.updated",
      data: {
        status: "active",
        severity: "low",
        located: false,
        changedFields: ["geometry"],
      },
    });
    expect(publicMapNotificationFor(event)?.topic).toBe("public-map");
  });

  it("does not forward resource assignments or other aggregates", () => {
    expect(
      publicMapNotificationFor(
        incidentEvent({ eventType: "operations.incident.resource_assigned" }),
      ),
    ).toBeNull();
    expect(
      publicMapNotificationFor(
        incidentEvent({ eventType: "operations.resource.created" }),
      ),
    ).toBeNull();
  });

  it("maps participation events to the participation topic, never admin", () => {
    expect(realtimeTopicFor("participation.proposal.approved")).toBe("participation");
    expect(realtimeTopicFor("participation.cycle.published")).toBe("participation");
    expect(realtimeTopicFor("participation.voting.opened")).toBe("participation");
    expect(realtimeTopicFor("participation.results.published")).toBe("participation");
    expect(realtimeTopicFor("participation.meeting.published")).toBe("participation");
    expect(realtimeTopicFor("participation.resolution.recorded")).toBe("participation");
  });

  it("maps territorial assessment events to the territorial topic", () => {
    expect(
      realtimeTopicFor("geospatial.territorial-assessment.created"),
    ).toBe("territorial");
    expect(
      realtimeTopicFor("geospatial.territorial-assessment.updated"),
    ).toBe("territorial");
  });
});
