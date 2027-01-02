import { describe, expect, it } from "vitest";
import {
  navigationFor,
  participationManagementEntries,
} from "./navigation.ts";
import { permissionsForRole, type SessionUser } from "@civitas/contracts";

const base: SessionUser = {
  id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", email: "a@b.pt", displayName: "A",
  tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", tenantSlug: "alpha", tenantName: "Alpha",
  role: "viewer", permissions: [], platformAdmin: false, mfaEnabled: false, locale: null,
};

const hrefs = (session: SessionUser | null) => navigationFor(session).map((item) => item.href);

describe("navigationFor", () => {
  it("gives anonymous visitors only public destinations", () => {
    expect(hrefs(null)).toEqual(["/", "/services", "/search", "/faq", "/service-status", "/edicts", "/alerts", "/roads", "/support-points", "/risks", "/coverage", "/toponymy", "/weather", "/map", "/documents", "/open-data", "/events", "/news", "/careers", "/suppliers", "/participation", "/assemblies", "/suggest", "/balcao", "/appointments", "/complaints", "/payments", "/transparency", "/licensing", "/housing", "/education", "/culture", "/associations", "/health", "/tourism", "/commerce", "/cemeteries", "/social-support", "/freguesias", "/accessibility", "/mobility", "/login"]);
  });
  it("shows assembly management only with assembly:manage", () => {
    expect(hrefs(base)).toContain("/assemblies");
    expect(hrefs(base)).not.toContain("/assemblies/manage");
    expect(hrefs({ ...base, permissions: ["assembly:manage"] })).toContain("/assemblies/manage");
  });
  it("shows participation to members only with participation:read", () => {
    expect(hrefs(base)).not.toContain("/participation");
    expect(hrefs({ ...base, permissions: ["participation:read"] })).toContain("/participation");
  });
  it("gives members the operational sections", () => {
    const items = hrefs(base);
    expect(items).toContain("/workspace");
    expect(items).toContain("/alerts");
    expect(items).toContain("/roads");
    expect(items).not.toContain("/team");
    expect(items).not.toContain("/platform");
  });
  it("shows mobility management only with incidents:read", () => {
    expect(hrefs(base)).toContain("/mobility");
    expect(hrefs(base)).not.toContain("/mobility/manage");
    expect(hrefs({ ...base, permissions: ["incidents:read"] })).toContain(
      "/mobility/manage",
    );
  });
  it("shares the public catalogue and gates staff open data on layers:read", () => {
    expect(hrefs(null)).toContain("/open-data");
    expect(hrefs(base)).toContain("/open-data");
    expect(hrefs(base)).not.toContain("/workspace/open-data");
    expect(hrefs({ ...base, permissions: ["layers:read"] })).toContain(
      "/workspace/open-data",
    );
  });

  it("gates administration on admin:manage and platform on platformAdmin", () => {
    const admin = { ...base, role: "tenant_admin" as const, permissions: ["admin:manage"] };
    expect(hrefs(admin)).toEqual(expect.arrayContaining(["/team", "/audit", "/settings"]));
    expect(hrefs({ ...admin, platformAdmin: true })).toContain("/platform");
  });
});

const entryHrefs = (session: SessionUser | null) =>
  participationManagementEntries(session).map((item) => item.href);

describe("participationManagementEntries", () => {
  it("gives anonymous visitors no management entry", () => {
    expect(entryHrefs(null)).toEqual([]);
  });
  it("gives a viewer no management entry", () => {
    const viewer = { ...base, role: "viewer" as const, permissions: [...permissionsForRole("viewer")] };
    expect(entryHrefs(viewer)).toEqual([]);
  });
  it("gives an operator the review board only", () => {
    const operator = { ...base, role: "operator" as const, permissions: [...permissionsForRole("operator")] };
    expect(entryHrefs(operator)).toEqual(["/participation/review"]);
  });
  it("gives a tenant administrator every management board", () => {
    const admin = { ...base, role: "tenant_admin" as const, permissions: [...permissionsForRole("tenant_admin")] };
    expect(entryHrefs(admin)).toEqual([
      "/assemblies/manage",
      "/participation/review",
      "/participation/results",
    ]);
  });
  it("shows results to a publisher without cycle management", () => {
    const publisher = { ...base, permissions: ["participation:read", "participation:publish"] };
    expect(entryHrefs(publisher)).toEqual(["/participation/results"]);
  });
});
