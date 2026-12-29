import { describe, expect, it } from "vitest";
import { isSameOriginMutation } from "./origin-guard.ts";

const base = {
  method: "POST",
  origin: "http://riverton.localhost:3000",
  host: "riverton.localhost:3000",
  forwardedHost: null,
  secFetchSite: "same-origin",
};

describe("isSameOriginMutation", () => {
  it("allows safe methods regardless of origin", () => {
    expect(isSameOriginMutation({ ...base, method: "GET", origin: "http://evil.example" })).toBe(true);
  });
  it("allows a same-origin mutation", () => {
    expect(isSameOriginMutation(base)).toBe(true);
  });
  it("rejects a cross-site Origin", () => {
    expect(isSameOriginMutation({ ...base, origin: "http://evil.example" })).toBe(false);
  });
  it("rejects a sibling-subdomain Origin", () => {
    expect(isSameOriginMutation({ ...base, origin: "http://northport.localhost:3000" })).toBe(false);
  });
  it("rejects an explicit cross-site fetch signal", () => {
    expect(isSameOriginMutation({ ...base, secFetchSite: "cross-site" })).toBe(false);
  });
  it("allows header-less non-browser calls (session still required)", () => {
    expect(isSameOriginMutation({ ...base, origin: null, secFetchSite: null })).toBe(true);
  });
  it("rejects a malformed Origin", () => {
    expect(isSameOriginMutation({ ...base, origin: "not a url" })).toBe(false);
  });
  it("allows when only the Origin carries the port", () => {
    expect(isSameOriginMutation({ ...base, host: "riverton.localhost" })).toBe(true);
  });
  it("rejects when both sides carry different ports", () => {
    expect(isSameOriginMutation({ ...base, host: "riverton.localhost:8443" })).toBe(false);
  });
  it("matches a forwarded host behind a proxy, ignoring default ports", () => {
    expect(
      isSameOriginMutation({
        ...base,
        origin: "https://riverton.example",
        host: "internal:3000",
        forwardedHost: "riverton.example:443",
      }),
    ).toBe(true);
  });
});
