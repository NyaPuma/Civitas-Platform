import { describe, expect, it } from "vitest";
import {
  navigationFor,
  participationManagementEntries,
} from "./navigation.ts";
import { permissionsForRole, type SessionUser } from "@civitas/contracts";

const base: SessionUser = {
  id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", email: "a@b.pt", displayName: "A",
  tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", tenantSlug: "alpha", tenantName: "Alpha",
  role: "viewer", permissions: [], platformAdmin: false, locale: null,
};

const hrefs = (session: SessionUser | null) => navigationFor(session).map((item) => item.href);

describe("navigationFor", () => {
  it("gives anonymous visitors only public destinations", () => {
    expect(hrefs(null)).toEqual(["/", "/services", "/alerts", "/roads", "/support-points", "/risks", "/map", "/documents", "/events", "/news", "/careers", "/suppliers", "/participation", "/assemblies", "/suggest", "/login"]);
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
