import { describe, expect, it } from "vitest";
import { isSlaOverdue, trackingCodeFromQuery } from "./incident-tracking";

const NOW = new Date("2026-12-26T12:00:00.000Z");

describe("incident tracking helpers", () => {
  it("marks only a reported incident with a passed valid SLA deadline", () => {
    expect(
      isSlaOverdue(
        { status: "reported", slaDueAt: "2026-12-26T11:59:59.000Z" },
        NOW,
      ),
    ).toBe(true);
    expect(
      isSlaOverdue(
        { status: "reported", slaDueAt: "2026-12-26T12:00:01.000Z" },
        NOW,
      ),
    ).toBe(false);
    expect(
      isSlaOverdue(
        { status: "active", slaDueAt: "2026-12-26T11:00:00.000Z" },
        NOW,
      ),
    ).toBe(false);
    expect(
      isSlaOverdue(
        { status: "resolved", slaDueAt: "2026-12-26T11:00:00.000Z" },
        NOW,
      ),
    ).toBe(false);
    expect(isSlaOverdue({ status: "reported", slaDueAt: null }, NOW)).toBe(
      false,
    );
    expect(
      isSlaOverdue({ status: "reported", slaDueAt: "not-a-date" }, NOW),
    ).toBe(false);
  });

  it("accepts one trimmed query code and rejects ambiguous values", () => {
    expect(trackingCodeFromQuery("  AB12-CD34  ")).toBe("AB12-CD34");
    expect(trackingCodeFromQuery(["AB12-CD34"])).toBe("");
    expect(trackingCodeFromQuery(undefined)).toBe("");
  });
});
