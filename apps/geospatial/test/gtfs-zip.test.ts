import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseCsvRows, unzipTextEntries } from "../src/gtfs-zip.ts";

function makeZip(entries: Array<{ name: string; data: Buffer; method: 0 | 8 }>): Buffer {
  const chunks: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const compressed = entry.method === 8 ? deflateRawSync(entry.data) : entry.data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(entry.method, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(entry.method, 10);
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

describe("GTFS zip reader", () => {
  it("reads stored and deflated entries by basename", () => {
    const zip = makeZip([
      { name: "feed/stops.txt", data: Buffer.from("stop_id,stop_name\n1,Central\n"), method: 0 },
      { name: "stop_times.txt", data: Buffer.from("trip_id,stop_id\nT1,1\n"), method: 8 },
    ]);
    const entries = unzipTextEntries(zip);
    expect(entries.get("stops.txt")).toContain("Central");
    expect(entries.get("stop_times.txt")).toContain("T1");
  });

  it("rejects non-zip input", () => {
    expect(() => unzipTextEntries(Buffer.from("not a zip at all"))).toThrow(/ZIP/);
  });

  it("parses CSV rows with quoted commas", () => {
    const rows = parseCsvRows('stop_id,stop_name\n1,"Central, Main"\n');
    expect(rows[0]).toEqual({ stop_id: "1", stop_name: "Central, Main" });
  });
});
