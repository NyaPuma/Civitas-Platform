import {
  listPublicEventsResponseSchema,
  publicIncidentPinsResponseSchema,
  type IncidentSeverity,
  type PublicEvent,
  type PublicIncidentPin,
} from "@civitas/contracts";

/** Only the highest severities pulse; the rest are static dots. */
const PULSING_SEVERITIES: ReadonlySet<string> = new Set(["critical", "high"]);

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/**
 * Flattened view of one sanitized public pin. Built field by field from the
 * projection, so nothing beyond these keys (title, description, location
 * text) can reach the map or the register even if a payload grows fields.
 */
export interface PublicPinView {
  reference: string;
  type: PublicIncidentPin["type"];
  severity: IncidentSeverity;
  status: PublicIncidentPin["status"];
  lon: number;
  lat: number;
  updatedAt: string;
  pulses: boolean;
}

export function shouldPulse(severity: string): boolean {
  return PULSING_SEVERITIES.has(severity);
}

/** Marker classes keyed by severity; pulsing severities add the ring class. */
export function pinMarkerClass(view: PublicPinView): string {
  const base = `live-pin live-pin-${view.severity}`;
  return view.pulses ? `${base} live-pin-pulsing` : base;
}

/**
 * One pin as a view, or null when it must not be shown: resolved pins are
 * gone, and pins without finite in-range coordinates cannot be placed.
 */
export function toPublicPinView(
  pin: PublicIncidentPin,
): PublicPinView | null {
  if (!pin || pin.status === "resolved") return null;
  const geometry = pin.geometry;
  if (
    !geometry ||
    !Number.isFinite(geometry.lon) ||
    !Number.isFinite(geometry.lat) ||
    geometry.lon < -180 ||
    geometry.lon > 180 ||
    geometry.lat < -90 ||
    geometry.lat > 90
  ) {
    return null;
  }
  return {
    reference: pin.reference,
    type: pin.type,
    severity: pin.severity,
    status: pin.status,
    lon: geometry.lon,
    lat: geometry.lat,
    updatedAt: pin.updatedAt,
    pulses: shouldPulse(pin.severity),
  };
}

/** Visible pins, most severe first, then most recently updated. */
export function visiblePublicPins(
  pins: readonly PublicIncidentPin[],
): PublicPinView[] {
  return pins
    .map(toPublicPinView)
    .filter((view): view is PublicPinView => view !== null)
    .sort((a, b) => {
      const rank = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      if (rank !== 0) return rank;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
}

/**
 * Flattened view of one located public event. Event pins are static (they
 * never pulse): the public list is refreshed on load, focus and reconnect
 * only - there is no content outbox in this phase.
 */
export interface EventPinView {
  id: string;
  title: string;
  category: PublicEvent["category"];
  lon: number;
  lat: number;
  startsAt: string;
}

export const EVENT_PIN_CLASS = "live-pin live-pin-event";

export function visibleEventPins(
  events: readonly PublicEvent[],
): EventPinView[] {
  const views: EventPinView[] = [];
  for (const event of events) {
    const geometry = event.geometry;
    if (
      !geometry ||
      !Number.isFinite(geometry.lon) ||
      !Number.isFinite(geometry.lat) ||
      geometry.lon < -180 ||
      geometry.lon > 180 ||
      geometry.lat < -90 ||
      geometry.lat > 90
    ) {
      continue;
    }
    views.push({
      id: event.id,
      title: event.title,
      category: event.category,
      lon: geometry.lon,
      lat: geometry.lat,
      startsAt: event.startsAt,
    });
  }
  return views;
}

/** Client read path for the public events BFF proxy; null on any failure. */
export async function fetchPublicEventPins(): Promise<EventPinView[] | null> {
  try {
    const response = await fetch("/api/public/events", { cache: "no-store" });
    if (!response.ok) return null;
    const parsed = listPublicEventsResponseSchema.safeParse(
      await response.json(),
    );
    if (!parsed.success) return null;
    return visibleEventPins(parsed.data.items);
  } catch {
    return null;
  }
}

/**
 * Client read path for the BFF proxy. Returns null on any failure or
 * malformed payload so callers can keep the last good pins (or show an
 * error) instead of trusting a partial response.
 */
export async function fetchPublicPins(): Promise<PublicPinView[] | null> {
  try {
    const response = await fetch("/api/public/pins", { cache: "no-store" });
    if (!response.ok) return null;
    const parsed = publicIncidentPinsResponseSchema.safeParse(
      await response.json(),
    );
    if (!parsed.success) return null;
    return visiblePublicPins(parsed.data.items);
  } catch {
    return null;
  }
}
