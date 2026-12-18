import { describe, expect, it } from "vitest";
import {
  parseRealtimeChannel,
  realtimeChannel,
  tenantRoom,
} from "../src/rooms.ts";

const TENANT = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

describe("tenant rooms and channels", () => {
  it("derives room names from the tenant and topic", () => {
    expect(tenantRoom(TENANT, "operational-feed")).toBe(
      `tenant:${TENANT}:operational-feed`,
    );
  });

  it("round-trips the realtime channel", () => {
    expect(parseRealtimeChannel(realtimeChannel(TENANT))).toBe(TENANT);
  });

  it("rejects foreign or malformed channels", () => {
    expect(parseRealtimeChannel("civitas:rt:not-a-uuid")).toBeNull();
    expect(parseRealtimeChannel("other:channel")).toBeNull();
  });

  it("rejects invalid tenant ids instead of building a broad room", () => {
    expect(() => tenantRoom("*", "admin")).toThrow();
    expect(() => realtimeChannel("all")).toThrow();
  });
});
