import { describe, expect, it } from "vitest";
import { tenantBrandingDefaults } from "@civitas/contracts";
import { brandingStyle } from "./branding.ts";
import { parseResolvedTenant } from "./tenant.ts";

const BASE = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  slug: "alpha",
  name: "Alpha",
  status: "active",
};

describe("tenant resolution payload", () => {
  it("defaults branding when a stale payload has none", () => {
    const tenant = parseResolvedTenant(BASE);
    expect(tenant?.branding).toEqual(tenantBrandingDefaults);
    // The layout calls this for every page; it must not throw.
    expect(() => brandingStyle(tenant!.branding)).not.toThrow();
  });

  it("keeps valid branding and rejects a malformed tenant", () => {
    const branding = {
      accentColor: "#35506b",
      surfaceTint: "#eef2f6",
      fontKey: "source-serif",
      hasLogo: false,
      logoAlt: null,
      logoVersion: 0,
    };
    expect(parseResolvedTenant({ ...BASE, branding })?.branding).toEqual(branding);
    expect(parseResolvedTenant({ ...BASE, tenantId: "not-a-uuid" })).toBeNull();
  });
});
