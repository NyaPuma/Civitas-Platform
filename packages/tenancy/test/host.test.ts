import { describe, expect, it } from "vitest";
import { normalizeHost, requestHost } from "../src/host.ts";

describe("normalizeHost", () => {
  it("strips port, lowercases and removes a trailing dot", () => {
    expect(normalizeHost("Riverton.LocalHost:3000")).toBe("riverton.localhost");
    expect(normalizeHost("riverton.localhost.")).toBe("riverton.localhost");
  });

  it("accepts a full origin and keeps only the host", () => {
    expect(normalizeHost("http://riverton.localhost:3000/path")).toBe(
      "riverton.localhost",
    );
  });

  it("rejects empty, IPv6, userinfo and malformed values", () => {
    expect(normalizeHost(undefined)).toBeNull();
    expect(normalizeHost("")).toBeNull();
    expect(normalizeHost("[::1]:3000")).toBeNull();
    expect(normalizeHost("evil host")).toBeNull();
    expect(normalizeHost("a..b")).toBeNull();
  });
});

describe("requestHost", () => {
  it("uses the host header when the proxy is not trusted", () => {
    expect(
      requestHost({
        host: "riverton.localhost:3000",
        forwardedHost: "attacker.example",
        trustProxy: false,
      }),
    ).toBe("riverton.localhost");
  });

  it("uses the first forwarded host when the proxy is trusted", () => {
    expect(
      requestHost({
        host: "internal:4001",
        forwardedHost: "riverton.localhost:3000, proxy.local",
        trustProxy: true,
      }),
    ).toBe("riverton.localhost");
  });
});
