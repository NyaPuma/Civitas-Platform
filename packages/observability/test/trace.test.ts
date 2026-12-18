import { describe, expect, it } from "vitest";
import {
  continueOrStartTrace,
  formatTraceparent,
  parseTraceparent,
} from "../src/trace.ts";

const VALID = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

describe("trace context", () => {
  it("parses and formats a valid traceparent", () => {
    const context = parseTraceparent(VALID);
    expect(context).not.toBeNull();
    expect(formatTraceparent(context!)).toBe(VALID);
  });

  it("rejects malformed or all-zero traceparents", () => {
    expect(parseTraceparent(undefined)).toBeNull();
    expect(parseTraceparent("garbage")).toBeNull();
    expect(
      parseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01"),
    ).toBeNull();
  });

  it("continues an inbound trace id but not its span id", () => {
    const context = continueOrStartTrace(VALID);
    expect(context.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    expect(context.spanId).not.toBe("00f067aa0ba902b7");
  });
});
