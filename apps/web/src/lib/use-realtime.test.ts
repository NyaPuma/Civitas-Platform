import { describe, expect, it } from "vitest";
import {
  MAX_SESSION_REFRESH_ATTEMPTS,
  realtimeRetryDelay,
} from "./use-realtime.ts";

describe("realtime retry policy", () => {
  it("backs off exponentially with a 30s cap", () => {
    expect(realtimeRetryDelay(0)).toBe(500);
    expect(realtimeRetryDelay(1)).toBe(1000);
    expect(realtimeRetryDelay(2)).toBe(2000);
    expect(realtimeRetryDelay(5)).toBe(16_000);
    expect(realtimeRetryDelay(20)).toBe(30_000);
    expect(realtimeRetryDelay(-1)).toBe(500);
  });

  it("bounds session refresh attempts", () => {
    expect(MAX_SESSION_REFRESH_ATTEMPTS).toBeGreaterThan(0);
    expect(MAX_SESSION_REFRESH_ATTEMPTS).toBeLessThanOrEqual(5);
  });
});
