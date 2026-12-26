import { describe, expect, it } from "vitest";
import {
  createIncidentRequestSchema,
  incidentSchema,
  INCIDENT_TYPES,
  publicIncidentPinSchema,
  publicIncidentTrackingResponseSchema,
  publicIncidentTrackingSchema,
  publicReportResponseSchema,
  updateIncidentRequestSchema,
} from "../src/incidents.ts";

describe("incident contracts", () => {
  it("includes road_closure among the incident types", () => {
    expect(INCIDENT_TYPES).toContain("road_closure");
    expect(
      createIncidentRequestSchema.parse({
        title: "Closed road",
        type: "road_closure",
        severity: "medium",
        geometry: { lon: -8.8, lat: 39.5 },
      }).geometry,
    ).toEqual({ lon: -8.8, lat: 39.5 });
  });

  it("bounds geometry coordinates", () => {
    const base = { title: "Bad point", type: "fire", severity: "low" };
    expect(() =>
      createIncidentRequestSchema.parse({
        ...base,
        geometry: { lon: 181, lat: 0 },
      }),
    ).toThrow();
    expect(() =>
      createIncidentRequestSchema.parse({
        ...base,
        geometry: { lon: 0, lat: -91 },
      }),
    ).toThrow();
  });

  it("lets an update carry corrections without a status change", () => {
    expect(
      updateIncidentRequestSchema.parse({
        severity: "high",
        geometry: { lon: 1, lat: 2 },
        expectedVersion: 3,
      }).status,
    ).toBeUndefined();
    expect(() =>
      updateIncidentRequestSchema.parse({ expectedVersion: 1 }),
    ).toThrow();
  });

  it("carries geometry, source and report category on an incident", () => {
    const incident = incidentSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Pothole",
      description: null,
      type: "other",
      severity: "low",
      status: "reported",
      location: null,
      geometry: { lon: -8.8, lat: 39.5 },
      source: "public_report",
      reportCategory: "pothole",
      trackingCode: "AB12-CD34-EF56-GH78",
      alsoSeenCount: 2,
      slaDueAt: "2026-12-24T00:00:00.000Z",
      version: 1,
      occurredAt: "2026-12-21T00:00:00.000Z",
      createdAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
    });
    expect(incident.source).toBe("public_report");
    expect(incident.reportCategory).toBe("pothole");
    expect(incident.trackingCode).toBe("AB12-CD34-EF56-GH78");
    expect(incident.alsoSeenCount).toBe(2);
    expect(incident.slaDueAt).toBe("2026-12-24T00:00:00.000Z");
  });

  it("carries null tracking fields on a staff-created incident", () => {
    const incident = incidentSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Staff report",
      description: null,
      type: "fire",
      severity: "high",
      status: "reported",
      location: null,
      geometry: null,
      source: "staff",
      reportCategory: null,
      trackingCode: null,
      alsoSeenCount: 0,
      slaDueAt: null,
      version: 1,
      occurredAt: "2026-12-21T00:00:00.000Z",
      createdAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
    });
    expect(incident.trackingCode).toBeNull();
    expect(incident.alsoSeenCount).toBe(0);
    expect(incident.slaDueAt).toBeNull();
  });

  it("rejects a negative also-seen count", () => {
    expect(() =>
      incidentSchema.parse({
        id: "11111111-1111-4111-8111-111111111111",
        title: "Pothole",
        description: null,
        type: "other",
        severity: "low",
        status: "reported",
        location: null,
        geometry: null,
        source: "public_report",
        reportCategory: "pothole",
        trackingCode: null,
        alsoSeenCount: -1,
        slaDueAt: null,
        version: 1,
        occurredAt: "2026-12-21T00:00:00.000Z",
        createdAt: "2026-12-21T00:00:00.000Z",
        updatedAt: "2026-12-21T00:00:00.000Z",
      }),
    ).toThrow();
  });

  it("requires a tracking code and merged flag on a public report response", () => {
    expect(
      publicReportResponseSchema.parse({
        reference: "11111111-1111-4111-8111-111111111111",
        trackingCode: "AB12-CD34-EF56-GH78",
        merged: false,
      }),
    ).toEqual({
      reference: "11111111-1111-4111-8111-111111111111",
      trackingCode: "AB12-CD34-EF56-GH78",
      merged: false,
    });
    expect(() =>
      publicReportResponseSchema.parse({
        reference: "11111111-1111-4111-8111-111111111111",
      }),
    ).toThrow();
    expect(() =>
      publicReportResponseSchema.parse({
        reference: "11111111-1111-4111-8111-111111111111",
        trackingCode: "AB12-CD34-EF56-GH78",
      }),
    ).toThrow();
  });

  it("shapes the sanitized public tracking projection", () => {
    const tracking = publicIncidentTrackingSchema.parse({
      category: "pothole",
      status: "active",
      submittedAt: "2026-12-21T00:00:00.000Z",
      acceptedAt: "2026-12-22T00:00:00.000Z",
      resolvedAt: null,
      alsoSeenCount: 3,
      slaDueAt: "2026-12-24T00:00:00.000Z",
      timeline: [
        { status: "submitted", at: "2026-12-21T00:00:00.000Z" },
        { status: "accepted", at: "2026-12-22T00:00:00.000Z" },
      ],
      description: "must not survive",
      geometry: { lon: -8.8, lat: 39.5 },
      actorUserId: "11111111-1111-4111-8111-111111111111",
    }) as Record<string, unknown>;
    expect(Object.keys(tracking).sort()).toEqual(
      [
        "acceptedAt",
        "alsoSeenCount",
        "category",
        "resolvedAt",
        "slaDueAt",
        "status",
        "submittedAt",
        "timeline",
      ].sort(),
    );
    expect(
      publicIncidentTrackingResponseSchema.parse({
        category: "pothole",
        status: "reported",
        submittedAt: "2026-12-21T00:00:00.000Z",
        acceptedAt: null,
        resolvedAt: null,
        alsoSeenCount: 0,
        slaDueAt: "2026-12-24T00:00:00.000Z",
        timeline: [{ status: "submitted", at: "2026-12-21T00:00:00.000Z" }],
      }).timeline,
    ).toEqual([{ status: "submitted", at: "2026-12-21T00:00:00.000Z" }]);
    expect(() =>
      publicIncidentTrackingSchema.parse({
        category: "pothole",
        status: "reported",
        submittedAt: "2026-12-21T00:00:00.000Z",
        acceptedAt: null,
        resolvedAt: null,
        alsoSeenCount: -1,
        slaDueAt: null,
        timeline: [],
      }),
    ).toThrow();
  });

  it("strips free text from a public pin", () => {
    const pin = publicIncidentPinSchema.parse({
      reference: "11111111-1111-4111-8111-111111111111",
      type: "fire",
      severity: "high",
      status: "active",
      geometry: { lon: -8.8, lat: 39.5 },
      updatedAt: "2026-12-21T00:00:00.000Z",
      description: "must not survive",
      location: "must not survive",
    }) as Record<string, unknown>;
    expect(Object.keys(pin).sort()).toEqual(
      ["geometry", "reference", "severity", "status", "type", "updatedAt"].sort(),
    );
  });
});
