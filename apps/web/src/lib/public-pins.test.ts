import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicIncidentPin } from "@civitas/contracts";
import {
  fetchPublicPins,
  pinMarkerClass,
  shouldPulse,
  toPublicPinView,
  visiblePublicPins,
} from "./public-pins";

const REFERENCE = "11111111-1111-4111-8111-111111111111";

function pin(
  overrides: Partial<PublicIncidentPin> = {},
): PublicIncidentPin {
  return {
    reference: REFERENCE,
    type: "fire",
    severity: "high",
    status: "active",
    geometry: { lon: -8.62, lat: 41.16 },
    updatedAt: "2026-12-21T10:00:00.000Z",
    ...overrides,
  };
}

describe("shouldPulse", () => {
  it("pulses only critical and high severities", () => {
    expect(shouldPulse("critical")).toBe(true);
    expect(shouldPulse("high")).toBe(true);
    expect(shouldPulse("medium")).toBe(false);
    expect(shouldPulse("low")).toBe(false);
  });
});

describe("pinMarkerClass", () => {
  it("keys the pulsing class by severity", () => {
    expect(pinMarkerClass(toPublicPinView(pin({ severity: "critical" }))!)).toBe(
      "live-pin live-pin-critical live-pin-pulsing",
    );
    expect(pinMarkerClass(toPublicPinView(pin({ severity: "low" }))!)).toBe(
      "live-pin live-pin-low",
    );
  });
});

describe("toPublicPinView", () => {
  it("projects exactly the public pin shape, dropping any extra fields", () => {
    const withExtras = {
      ...pin(),
      title: "Secret title",
      description: "Secret description",
      location: "Secret place",
    } as PublicIncidentPin;
    const view = toPublicPinView(withExtras);
    expect(view).toEqual({
      reference: REFERENCE,
      type: "fire",
      severity: "high",
      status: "active",
      lon: -8.62,
      lat: 41.16,
      updatedAt: "2026-12-21T10:00:00.000Z",
      pulses: true,
    });
    expect(Object.keys(view ?? {}).sort()).toEqual(
      [
        "lat",
        "lon",
        "pulses",
        "reference",
        "severity",
        "status",
        "type",
        "updatedAt",
      ].sort(),
    );
  });

  it("drops resolved pins and pins without usable geometry", () => {
    expect(toPublicPinView(pin({ status: "resolved" }))).toBeNull();
    expect(
      toPublicPinView(pin({ geometry: { lon: 999, lat: 41 } })),
    ).toBeNull();
    expect(
      toPublicPinView({
        ...pin(),
        geometry: undefined as unknown as PublicIncidentPin["geometry"],
      }),
    ).toBeNull();
  });
});

describe("visiblePublicPins", () => {
  it("drops resolved pins and orders by severity, then newest first", () => {
    const low = pin({
      reference: "22222222-2222-4222-8222-222222222222",
      severity: "low",
      updatedAt: "2026-12-21T12:00:00.000Z",
    });
    const criticalOlder = pin({
      reference: "33333333-3333-4333-8333-333333333333",
      severity: "critical",
      updatedAt: "2026-12-21T09:00:00.000Z",
    });
    const criticalNewer = pin({
      severity: "critical",
      updatedAt: "2026-12-21T11:00:00.000Z",
    });
    const resolved = pin({
      reference: "44444444-4444-4444-8444-444444444444",
      status: "resolved",
      severity: "critical",
    });
    const views = visiblePublicPins([low, resolved, criticalOlder, criticalNewer]);
    expect(views.map((view) => view.reference)).toEqual([
      REFERENCE,
      criticalOlder.reference,
      low.reference,
    ]);
    expect(views.map((view) => view.pulses)).toEqual([true, true, false]);
  });
});

describe("fetchPublicPins", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns mapped views for a valid projection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ items: [pin(), pin({ status: "resolved" })] }),
      })),
    );
    const views = await fetchPublicPins();
    expect(views).toHaveLength(1);
    expect(views?.[0]?.reference).toBe(REFERENCE);
  });

  it("returns null on a failed or malformed response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
    );
    expect(await fetchPublicPins()).toBeNull();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ items: [{ nope: true }] }),
      })),
    );
    expect(await fetchPublicPins()).toBeNull();
  });
});
