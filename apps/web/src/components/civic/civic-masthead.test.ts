import { describe, expect, it } from "vitest";
import { identityModel } from "./civic-masthead.tsx";

const tenant = {
  tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  slug: "alpha", name: "Alpha", status: "active", defaultLocale: null,
  branding: { accentColor: "#7a2530", surfaceTint: "#f6f1e6", fontKey: "hyperlegible", hasLogo: false, logoAlt: null, logoVersion: 0 },
} as const;

describe("identity model", () => {
  it("shows the Civitas wordmark when the tenant has no logo", () => {
    expect(identityModel(tenant)).toEqual({
      name: "Alpha", logoUrl: null, logoAlt: "Alpha", showWordmark: true,
    });
  });

  it("uses the versioned logo URL and stored alt text when present", () => {
    const withLogo = { ...tenant, branding: { ...tenant.branding, hasLogo: true, logoAlt: "Alpha seal", logoVersion: 3 } };
    expect(identityModel(withLogo)).toEqual({
      name: "Alpha", logoUrl: "/api/tenant/logo?v=3", logoAlt: "Alpha seal", showWordmark: false,
    });
  });

  it("falls back to Civitas on an unknown host", () => {
    expect(identityModel(null)).toMatchObject({ name: "Civitas", showWordmark: true });
  });
});
