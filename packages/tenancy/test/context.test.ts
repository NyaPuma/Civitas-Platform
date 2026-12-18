import { describe, expect, it } from "vitest";
import { assertTenantMatch, requirePermission, TenantContextError } from "../src/context.ts";
import { isAllowedOrigin, matchOrigin } from "../src/origin.ts";

describe("assertTenantMatch", () => {
  it("accepts a matching host tenant and credential tenant", () => {
    expect(() =>
      assertTenantMatch("tenant-a", "tenant-a"),
    ).not.toThrow();
  });

  it("rejects a mismatched tenant", () => {
    expect(() => assertTenantMatch("tenant-b", "tenant-a")).toThrow(
      TenantContextError,
    );
  });

  it("fails closed when the host is unknown", () => {
    expect(() => assertTenantMatch(null, "tenant-a")).toThrow(
      TenantContextError,
    );
  });
});

describe("requirePermission", () => {
  it("allows a granted permission and rejects a missing one", () => {
    const context = { permissions: ["incidents:read"] };
    expect(() => requirePermission(context, "incidents:read")).not.toThrow();
    expect(() => requirePermission(context, "admin:manage")).toThrow(
      TenantContextError,
    );
  });
});

describe("origin matching", () => {
  it("matches exact origins", () => {
    expect(matchOrigin("http://localhost:3000", "http://localhost:3000")).toBe(true);
    expect(matchOrigin("http://localhost:3001", "http://localhost:3000")).toBe(false);
  });

  it("matches exactly one wildcard label", () => {
    expect(
      matchOrigin("http://riverton.localhost:3000", "http://*.localhost:3000"),
    ).toBe(true);
    expect(
      matchOrigin("http://a.b.localhost:3000", "http://*.localhost:3000"),
    ).toBe(false);
    expect(
      matchOrigin("http://evil.example:3000", "http://*.localhost:3000"),
    ).toBe(false);
  });

  it("requires an origin", () => {
    expect(isAllowedOrigin(undefined, ["http://localhost:3000"])).toBe(false);
  });
});
