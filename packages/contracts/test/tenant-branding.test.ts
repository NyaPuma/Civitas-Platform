import { describe, expect, it } from "vitest";
import {
  publicTenantBrandingSchema,
  resolvedTenantSchema,
  tenantBrandingDefaults,
  tenantBrandingSchema,
  updateTenantBrandingRequestSchema,
  uploadTenantLogoRequestSchema,
} from "../src/tenant-branding.ts";

const branding = {
  tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  accentColor: "#7a2530",
  surfaceTint: "#f6f1e6",
  fontKey: "hyperlegible" as const,
  hasLogo: false,
  logoAlt: null,
  logoVersion: 0,
  updatedAt: "2026-12-19T00:00:00.000Z",
};

describe("tenant branding contracts", () => {
  it("accepts a complete branding record", () => {
    expect(tenantBrandingSchema.parse(branding)).toEqual(branding);
  });

  it("rejects colours that are not lowercase hex", () => {
    expect(() => tenantBrandingSchema.parse({ ...branding, accentColor: "red" })).toThrow();
    expect(() => tenantBrandingSchema.parse({ ...branding, accentColor: "#ABCDEF" })).toThrow();
  });

  it("rejects unknown font keys", () => {
    expect(() => tenantBrandingSchema.parse({ ...branding, fontKey: "comic" })).toThrow();
  });

  it("allows partial updates but not empty colour strings", () => {
    expect(updateTenantBrandingRequestSchema.parse({ accentColor: "#35506b" })).toEqual({
      accentColor: "#35506b",
    });
    expect(() => updateTenantBrandingRequestSchema.parse({ surfaceTint: "" })).toThrow();
  });

  it("requires an alt text and a supported content type for logo uploads", () => {
    expect(() =>
      uploadTenantLogoRequestSchema.parse({ contentType: "image/png", altText: "", dataBase64: "AA==" }),
    ).toThrow();
    expect(() =>
      uploadTenantLogoRequestSchema.parse({ contentType: "image/svg+xml", altText: "Seal", dataBase64: "AA==" }),
    ).toThrow();
  });

  it("keeps the public projection free of internal fields", () => {
    const publicBranding = publicTenantBrandingSchema.parse(branding);
    expect(publicBranding).not.toHaveProperty("tenantId");
    expect(publicBranding).not.toHaveProperty("updatedAt");
  });

  it("defaults branding on a resolve payload written before branding existed", () => {
    const resolved = resolvedTenantSchema.parse({
      tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
      slug: "alpha",
      name: "Alpha",
      status: "active",
    });
    expect(resolved.branding).toEqual(tenantBrandingDefaults);
  });
});
