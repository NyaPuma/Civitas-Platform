import { describe, expect, it } from "vitest";
import { realtimeTopicFor } from "../../src/audit-consumer.ts";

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

  it("maps territorial assessment events to the territorial topic", () => {
    expect(
      realtimeTopicFor("geospatial.territorial-assessment.created"),
    ).toBe("territorial");
    expect(
      realtimeTopicFor("geospatial.territorial-assessment.updated"),
    ).toBe("territorial");
  });
});
