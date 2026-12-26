import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PublicIncidentTracking } from "@civitas/contracts";
import { PublicTracking } from "./public-tracking";

const messages: Record<string, string> = {
  "incidents.details": "Incident details",
  "incidents.alsoReported": "+{count} also reported",
  "incidents.slaDue": "Response target: {date} UTC",
  "incidents.overdue": "Response target passed",
  "incidents.history": "History",
  "incidents.trackingSteps.submitted": "Submitted",
  "incidents.trackingSteps.accepted": "Accepted",
  "incidents.trackingSteps.resolved": "Resolved",
  "incidents.reportCategories.pothole": "Pothole",
  "incidents.statuses.reported": "Reported",
  "incidents.statuses.active": "Active",
  "incidents.statuses.resolved": "Resolved",
  "common.utcDateTime": "{date} UTC",
};

function t(key: string, values: Record<string, string | number> = {}) {
  return Object.entries(values).reduce(
    (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
    messages[key] ?? key,
  );
}

function tracking(
  overrides: Partial<PublicIncidentTracking> = {},
): PublicIncidentTracking {
  return {
    category: "pothole",
    status: "reported",
    submittedAt: "2026-12-26T10:00:00.000Z",
    acceptedAt: null,
    resolvedAt: null,
    alsoSeenCount: 0,
    slaDueAt: "2026-12-29T10:00:00.000Z",
    timeline: [{ status: "submitted", at: "2026-12-26T10:00:00.000Z" }],
    ...overrides,
  };
}

describe("PublicTracking", () => {
  it("renders only the public timeline and also-reported count", () => {
    const html = renderToStaticMarkup(
      <PublicTracking
        tracking={tracking({
          status: "active",
          acceptedAt: "2026-12-26T11:00:00.000Z",
          alsoSeenCount: 2,
          timeline: [
            { status: "submitted", at: "2026-12-26T10:00:00.000Z" },
            { status: "accepted", at: "2026-12-26T11:00:00.000Z" },
          ],
        })}
        locale="en-GB"
        t={t}
      />,
    );
    expect(html).toContain("Pothole");
    expect(html).toContain("+2 also reported");
    expect(html).toContain("Submitted");
    expect(html).toContain("Accepted");
    expect(html).not.toContain("description");
    expect(html).not.toContain("geometry");
  });

  it("marks an overdue reported SLA but not an active one", () => {
    const overdue = renderToStaticMarkup(
      <PublicTracking
        tracking={tracking({ slaDueAt: "2000-01-01T00:00:00.000Z" })}
        locale="en-GB"
        t={t}
      />,
    );
    expect(overdue).toContain("Response target passed");

    const active = renderToStaticMarkup(
      <PublicTracking
        tracking={tracking({
          status: "active",
          slaDueAt: "2000-01-01T00:00:00.000Z",
        })}
        locale="en-GB"
        t={t}
      />,
    );
    expect(active).not.toContain("Response target passed");
  });
});
