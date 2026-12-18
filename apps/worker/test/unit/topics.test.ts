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

  it("maps geospatial events to the layer topic", () => {
    expect(realtimeTopicFor("geospatial.layer.import.requested")).toBe(
      "geospatial-layers",
    );
  });
});
