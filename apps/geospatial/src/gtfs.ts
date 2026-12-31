import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateGtfsImportResponse,
  GtfsDeparture,
  GtfsStop,
} from "@civitas/contracts";
import { BadRequestError, ServiceUnavailableError } from "@civitas/service-kit";
import { parseCsvRows, unzipTextEntries } from "./gtfs-zip.ts";

function scope(tenantId: string, actorId: string) {
  return { tenantId, actorId };
}

const MAX_STOP_TIMES = 200_000;

function optionalNumber(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Replace the tenant's GTFS feed from a ZIP archive (stops/routes/trips/
 * stop_times). Import is atomic: the previous feed is deleted in the same
 * transaction, so a bad archive never leaves a half feed behind.
 */
export async function importGtfsFeed(
  pool: Pool,
  tenantId: string,
  actorId: string,
  zipBuffer: Buffer,
): Promise<CreateGtfsImportResponse> {
  let entries: Map<string, string>;
  try {
    entries = unzipTextEntries(zipBuffer);
  } catch (error) {
    throw new BadRequestError(error instanceof Error ? error.message : "Invalid GTFS zip");
  }
  const stopsText = entries.get("stops.txt");
  const stopTimesText = entries.get("stop_times.txt");
  if (!stopsText || !stopTimesText) {
    throw new BadRequestError("GTFS feed must contain stops.txt and stop_times.txt");
  }
  const stops = parseCsvRows(stopsText)
    .filter((row) => row.stop_id)
    .map((row) => ({
      stopId: row.stop_id!,
      name: row.stop_name || row.stop_id!,
      code: row.stop_code || null,
      lon: optionalNumber(row.stop_lon),
      lat: optionalNumber(row.stop_lat),
    }));
  const routes = parseCsvRows(entries.get("routes.txt") ?? "")
    .filter((row) => row.route_id)
    .map((row) => ({
      routeId: row.route_id!,
      shortName: row.route_short_name || null,
      longName: row.route_long_name || null,
      routeType: optionalNumber(row.route_type),
    }));
  const trips = parseCsvRows(entries.get("trips.txt") ?? "")
    .filter((row) => row.trip_id)
    .map((row) => ({
      tripId: row.trip_id!,
      routeId: row.route_id ?? "",
      serviceId: row.service_id || null,
      directionId: optionalNumber(row.direction_id),
    }));
  const stopTimes = parseCsvRows(stopTimesText)
    .filter((row) => row.trip_id && row.stop_id && row.departure_time)
    .map((row) => ({
      tripId: row.trip_id!,
      stopId: row.stop_id!,
      arrivalTime: row.arrival_time || null,
      departureTime: row.departure_time!,
      stopSequence: optionalNumber(row.stop_sequence) ?? 0,
    }));
  if (stopTimes.length > MAX_STOP_TIMES) {
    throw new BadRequestError(`GTFS feed exceeds ${MAX_STOP_TIMES} stop times`);
  }

  return withTenantTransaction(pool, scope(tenantId, actorId), async (client) => {
    await client.query("DELETE FROM gtfs_stop_times WHERE tenant_id = $1", [tenantId]);
    await client.query("DELETE FROM gtfs_trips WHERE tenant_id = $1", [tenantId]);
    await client.query("DELETE FROM gtfs_routes WHERE tenant_id = $1", [tenantId]);
    await client.query("DELETE FROM gtfs_stops WHERE tenant_id = $1", [tenantId]);

    for (const stop of stops) {
      await client.query(
        `INSERT INTO gtfs_stops (tenant_id, stop_id, name, code, lon, lat)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, stop_id) DO NOTHING`,
        [tenantId, stop.stopId, stop.name, stop.code, stop.lon, stop.lat],
      );
    }
    for (const route of routes) {
      await client.query(
        `INSERT INTO gtfs_routes (tenant_id, route_id, short_name, long_name, route_type)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, route_id) DO NOTHING`,
        [tenantId, route.routeId, route.shortName, route.longName, route.routeType],
      );
    }
    for (const trip of trips) {
      await client.query(
        `INSERT INTO gtfs_trips (tenant_id, trip_id, route_id, service_id, direction_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, trip_id) DO NOTHING`,
        [tenantId, trip.tripId, trip.routeId, trip.serviceId, trip.directionId],
      );
    }
    // Bulk-insert stop times in chunks of 500 rows.
    const CHUNK = 500;
    for (let start = 0; start < stopTimes.length; start += CHUNK) {
      const chunk = stopTimes.slice(start, start + CHUNK);
      const values: unknown[] = [tenantId];
      const rows: string[] = [];
      chunk.forEach((row, index) => {
        const base = 2 + index * 5;
        rows.push(
          `($1, $${base}, $${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`,
        );
        values.push(row.tripId, row.stopId, row.arrivalTime, row.departureTime, row.stopSequence);
      });
      await client.query(
        `INSERT INTO gtfs_stop_times
           (tenant_id, trip_id, stop_id, arrival_time, departure_time, stop_sequence)
         VALUES ${rows.join(", ")}`,
        values,
      );
    }
    return {
      stops: stops.length,
      routes: routes.length,
      trips: trips.length,
      stopTimes: stopTimes.length,
    };
  });
}

interface StopRow {
  stop_id: string;
  name: string;
  code: string | null;
  lon: number | null;
  lat: number | null;
}

export async function listPublicGtfsStops(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
  query?: string,
): Promise<PaginatedResult<GtfsStop>> {
  const term = query?.trim() ? `%${query.trim()}%` : null;
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<StopRow, GtfsStop>(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM gtfs_stops
                   WHERE tenant_id = $1
                     AND ($2::text IS NULL OR name ILIKE $2 OR stop_id ILIKE $2)`,
        countParams: [tenantId, term],
        dataSql: `SELECT stop_id, name, code, lon, lat FROM gtfs_stops
                  WHERE tenant_id = $1
                    AND ($2::text IS NULL OR name ILIKE $2 OR stop_id ILIKE $2)
                  ORDER BY name, stop_id`,
        dataParams: [tenantId, term],
        params,
        mapRow: (row) => ({
          stopId: row.stop_id,
          name: row.name,
          code: row.code,
          lon: row.lon,
          lat: row.lat,
        }),
      }),
  );
}

interface DepartureRow {
  trip_id: string;
  route_id: string;
  route_short_name: string | null;
  route_long_name: string | null;
  departure_time: string;
  stop_sequence: number;
}

/** Next departures from a stop at/after a HH:MM:SS clock time (same-day). */
export async function listPublicGtfsDepartures(
  pool: Pool,
  tenantId: string,
  stopId: string,
  afterTime: string,
): Promise<GtfsDeparture[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<DepartureRow>(
        `SELECT st.trip_id, t.route_id, r.short_name AS route_short_name,
                r.long_name AS route_long_name, st.departure_time, st.stop_sequence
         FROM gtfs_stop_times st
         JOIN gtfs_trips t
           ON t.tenant_id = st.tenant_id AND t.trip_id = st.trip_id
         LEFT JOIN gtfs_routes r
           ON r.tenant_id = st.tenant_id AND r.route_id = t.route_id
         WHERE st.tenant_id = $1 AND st.stop_id = $2
           AND st.departure_time >= $3
         ORDER BY st.departure_time ASC, st.trip_id ASC
         LIMIT 10`,
        [tenantId, stopId, afterTime],
      );
      return result.rows.map((row) => ({
        tripId: row.trip_id,
        routeId: row.route_id,
        routeLabel: row.route_short_name ?? row.route_long_name,
        departureTime: row.departure_time,
        stopSequence: row.stop_sequence,
      }));
    },
  );
}

/**
 * GTFS-RT passthrough: the operator configures a JSON realtime endpoint
 * (GTFS_RT_URL); without one this stays honestly unavailable.
 */
export async function fetchGtfsRealtime(
  realtimeUrl: string,
  tripId?: string,
): Promise<unknown> {
  if (!realtimeUrl) {
    throw new ServiceUnavailableError("GTFS-RT is not configured on this deployment");
  }
  const url = new URL(realtimeUrl);
  if (tripId) url.searchParams.set("tripId", tripId);
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new ServiceUnavailableError("GTFS-RT service unavailable");
  }
  if (!response.ok) {
    throw new ServiceUnavailableError("GTFS-RT service unavailable");
  }
  return (await response.json().catch(() => null)) as unknown;
}
