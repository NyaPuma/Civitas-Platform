import { describe, expect, it } from "vitest";
import {
  createIncidentRequestSchema,
  incidentSchema,
  INCIDENT_TYPES,
  publicIncidentPinSchema,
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
      version: 1,
      occurredAt: "2026-12-21T00:00:00.000Z",
      createdAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
    });
    expect(incident.source).toBe("public_report");
    expect(incident.reportCategory).toBe("pothole");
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
