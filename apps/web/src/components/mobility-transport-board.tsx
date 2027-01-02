"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { GtfsDeparture, GtfsStop } from "@civitas/contracts";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return response.json();
}

type RealtimeState = "unknown" | "available" | "unavailable";

/** HH:MM:SS now, the contract `after` expects for next departures. */
function nowClock(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

export function MobilityTransportBoard({
  initialStops,
  initialDegraded,
}: {
  initialStops: GtfsStop[];
  initialDegraded: boolean;
}) {
  const t = useTranslations();
  const [stops, setStops] = useState<GtfsStop[]>(initialStops);
  const [searched, setSearched] = useState(false);
  const [degraded, setDegraded] = useState(initialDegraded);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<GtfsStop | null>(null);
  const [departures, setDepartures] = useState<GtfsDeparture[]>([]);
  const [departuresFailed, setDeparturesFailed] = useState(false);
  const [realtime, setRealtime] = useState<RealtimeState>("unknown");

  useEffect(() => {
    let cancelled = false;
    fetchJson("/api/public/mobility/gtfs/realtime")
      .then(() => {
        if (!cancelled) setRealtime("available");
      })
      .catch(() => {
        if (!cancelled) setRealtime("unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const search = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearched(true);
    setDegraded(false);
    try {
      const term = query.trim();
      const url = term
        ? `/api/public/mobility/gtfs/stops?q=${encodeURIComponent(term)}`
        : "/api/public/mobility/gtfs/stops";
      const body = (await fetchJson(url)) as { items: GtfsStop[] };
      setStops(body.items ?? []);
    } catch {
      setDegraded(true);
    }
  }, [query]);

  const showDepartures = useCallback(async (stop: GtfsStop) => {
    setSelected(stop);
    setDeparturesFailed(false);
    setDepartures([]);
    try {
      const url = `/api/public/mobility/gtfs/stops/${encodeURIComponent(stop.stopId)}/departures?after=${nowClock()}`;
      const body = (await fetchJson(url)) as { items: GtfsDeparture[] };
      setDepartures(body.items ?? []);
    } catch {
      setDeparturesFailed(true);
    }
  }, []);

  return (
    <div>
      <p>
        {realtime === "available" ? (
          <CivicStatusStamp tone="success">
            {t("mobility.realtimeAvailable")}
          </CivicStatusStamp>
        ) : realtime === "unavailable" ? (
          <CivicStatusStamp tone="warning">
            {t("mobility.realtimeUnavailable")}
          </CivicStatusStamp>
        ) : null}
      </p>
      <form className="inline-form" onSubmit={search}>
        <label>
          {t("mobility.stopSearchLabel")}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("mobility.stopSearchPlaceholder")}
          />
        </label>
        <button className="button" type="submit">
          {t("mobility.stopSearchLabel")}
        </button>
      </form>
      {degraded ? (
        <p className="degraded-note" role="alert">
          {t("errors.serviceUnavailable")}
        </p>
      ) : stops.length === 0 ? (
        <p>{searched ? t("mobility.stopsEmpty") : t("mobility.noTimetable")}</p>
      ) : (
        <CivicRecordList label={t("mobility.transportTitle")}>
          {stops.map((stop) => (
            <CivicRecordRow
              key={stop.stopId}
              title={stop.name}
              metadata={
                stop.code ? <span>{stop.code}</span> : undefined
              }
              actions={
                <button
                  className="button-secondary"
                  type="button"
                  aria-pressed={selected?.stopId === stop.stopId}
                  onClick={() => void showDepartures(stop)}
                >
                  {t("mobility.departuresAction")}: {stop.name}
                </button>
              }
            />
          ))}
        </CivicRecordList>
      )}

      {selected ? (
        <section aria-labelledby="mobility-departures" className="card">
          <h3 id="mobility-departures">
            {t("mobility.departuresTitle", { stop: selected.name })}
          </h3>
          {departuresFailed ? (
            <p className="degraded-note" role="alert">
              {t("errors.serviceUnavailable")}
            </p>
          ) : departures.length === 0 ? (
            <p>{t("mobility.departuresEmpty")}</p>
          ) : (
            <CivicRecordList>
              {departures.map((departure) => (
                <CivicRecordRow
                  key={`${departure.tripId}-${departure.departureTime}`}
                  title={
                    departure.routeLabel ?? departure.routeId
                  }
                  metadata={
                    <span>
                      <bdi dir="ltr">{departure.departureTime}</bdi>
                    </span>
                  }
                />
              ))}
            </CivicRecordList>
          )}
        </section>
      ) : null}
    </div>
  );
}
