import { deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  resetGeospatialTestDatabase,
  tokenFor,
  type GeospatialTestApp,
} from "../helpers.ts";

function makeZip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const chunks: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const compressed = deflateRawSync(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuf]));
    offset += local.length + nameBuf.length + compressed.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...centrals, eocd]);
}

const FEED = makeZip([
  {
    name: "stops.txt",
    data: Buffer.from(
      "stop_id,stop_name,stop_code,stop_lon,stop_lat\nS1,Central Station,C1,-8.62,41.16\nS2,Riverside,R2,-8.65,41.18\n",
    ),
  },
  {
    name: "routes.txt",
    data: Buffer.from("route_id,route_short_name,route_long_name,route_type\nR1,1,Blue Line,3\n"),
  },
  {
    name: "trips.txt",
    data: Buffer.from("route_id,service_id,trip_id,direction_id\nR1,WKD,T1,0\nR1,WKD,T2,1\n"),
  },
  {
    name: "stop_times.txt",
    data: Buffer.from(
      "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" +
        "T1,08:00:00,08:00:30,S1,1\n" +
        "T1,08:10:00,08:10:30,S2,2\n" +
        "T2,09:00:00,09:00:30,S1,1\n",
    ),
  },
]);

describe.skipIf(!integrationEnabled)("GTFS transit", () => {
  let test: GeospatialTestApp;
  let alphaToken: string;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    test = await createGeospatialTestApp();
    alphaToken = await tokenFor(test.keys, test.alpha);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("imports a GTFS zip and serves stops and next departures publicly", async () => {
    const imported = await test.built.app.inject({
      method: "POST",
      url: "/gtfs/import",
      headers: { ...auth(alphaToken), "content-type": "application/zip" },
      payload: FEED,
    });
    expect(imported.statusCode).toBe(201);
    expect(imported.json()).toMatchObject({
      stops: 2,
      routes: 1,
      trips: 2,
      stopTimes: 3,
    });

    const stops = await test.built.app.inject({
      method: "GET",
      url: "/public/gtfs/stops",
      headers: { host: "alpha.test" },
    });
    expect(stops.statusCode).toBe(200);
    const stopItems = (stops.json() as { items: Array<Record<string, unknown>> }).items;
    expect(stopItems.map((item) => item.name)).toEqual([
      "Central Station",
      "Riverside",
    ]);

    const departures = await test.built.app.inject({
      method: "GET",
      url: "/public/gtfs/stops/S1/departures?after=07:00:00",
      headers: { host: "alpha.test" },
    });
    expect(departures.statusCode).toBe(200);
    const items = (departures.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      tripId: "T1",
      routeLabel: "1",
      departureTime: "08:00:30",
    });

    const laterOnly = await test.built.app.inject({
      method: "GET",
      url: "/public/gtfs/stops/S1/departures?after=08:30:00",
      headers: { host: "alpha.test" },
    });
    const laterItems = (laterOnly.json() as { items: unknown[] }).items;
    expect(laterItems).toHaveLength(1);
  });

  it("replaces the feed atomically and rejects bad archives", async () => {
    const first = await test.built.app.inject({
      method: "POST",
      url: "/gtfs/import",
      headers: { ...auth(alphaToken), "content-type": "application/zip" },
      payload: FEED,
    });
    expect(first.statusCode).toBe(201);

    const bad = await test.built.app.inject({
      method: "POST",
      url: "/gtfs/import",
      headers: { ...auth(alphaToken), "content-type": "application/zip" },
      payload: Buffer.from("definitely not a zip"),
    });
    expect(bad.statusCode).toBe(400);

    // Previous feed still intact after the failed import.
    const stops = await test.built.app.inject({
      method: "GET",
      url: "/public/gtfs/stops",
      headers: { host: "alpha.test" },
    });
    expect((stops.json() as { items: unknown[] }).items).toHaveLength(2);

    // Re-import replaces rather than duplicates.
    const second = await test.built.app.inject({
      method: "POST",
      url: "/gtfs/import",
      headers: { ...auth(alphaToken), "content-type": "application/zip" },
      payload: FEED,
    });
    expect(second.statusCode).toBe(201);
    const after = await test.built.app.inject({
      method: "GET",
      url: "/public/gtfs/stops",
      headers: { host: "alpha.test" },
    });
    expect((after.json() as { items: unknown[] }).items).toHaveLength(2);
  });

  it("keeps GTFS-RT honestly unavailable when not configured", async () => {
    const realtime = await test.built.app.inject({
      method: "GET",
      url: "/public/gtfs/realtime",
      headers: { host: "alpha.test" },
    });
    expect(realtime.statusCode).toBe(503);
  });

  it("publishes accessibility barriers and updates their removal status", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/accessibility-barriers",
      headers: auth(alphaToken),
      payload: {
        kind: "missing_ramp",
        label: "Steps without ramp at library entrance",
        parish: "Centro",
        lon: -8.62,
        lat: 41.16,
        status: "reported",
      },
    });
    expect(created.statusCode).toBe(201);
    const barrier = created.json() as { id: string; version: number };

    const pub = await test.built.app.inject({
      method: "GET",
      url: "/public/accessibility-barriers",
      headers: { host: "alpha.test" },
    });
    const items = (pub.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "missing_ramp", status: "reported" });

    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/accessibility-barriers/${barrier.id}`,
      headers: auth(alphaToken),
      payload: { status: "in_progress", expectedVersion: barrier.version },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ status: "in_progress", version: 2 });
  });
});
