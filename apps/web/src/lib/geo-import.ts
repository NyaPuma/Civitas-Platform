/**
 * Client-side conversion for the geospatial import wizard. GeoJSON and CSV
 * files become NDJSON feature lines for the existing import endpoint; the
 * worker validates each feature and converts PT-TM06 (EPSG:3763) projected
 * coordinates to WGS84.
 */

export interface ConvertedImport {
  ndjson: string;
  count: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function geoJsonTextToNdjson(text: string): ConvertedImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Invalid JSON");
  }
  let features: unknown[] = [];
  if (isRecord(parsed) && parsed.type === "FeatureCollection") {
    features = Array.isArray(parsed.features) ? parsed.features : [];
  } else if (isRecord(parsed) && parsed.type === "Feature") {
    features = [parsed];
  } else if (isRecord(parsed) && typeof parsed.type === "string") {
    features = [
      { type: "Feature", geometry: parsed, properties: {} },
    ];
  } else {
    throw new Error("Expected a GeoJSON FeatureCollection, Feature or geometry");
  }
  const lines = features
    .filter(isRecord)
    .map((feature) =>
      JSON.stringify({
        type: "Feature",
        geometry: feature.geometry ?? null,
        properties: isRecord(feature.properties) ? feature.properties : {},
        ...(typeof feature.id === "string" || typeof feature.id === "number"
          ? { id: feature.id }
          : {}),
      }),
    );
  return { ndjson: lines.join("\n") + (lines.length ? "\n" : ""), count: lines.length };
}

function splitCsvLine(line: string, delimiter: "," | ";"): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

export function csvTextToNdjson(text: string): ConvertedImport {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) throw new Error("CSV needs a header row and at least one data row");
  const delimiter: "," | ";" = lines[0]!.includes(";") ? ";" : ",";
  const headers = splitCsvLine(lines[0]!, delimiter).map((header) =>
    header.toLowerCase(),
  );
  const lonIndex = headers.findIndex((h) =>
    ["lon", "longitude", "lng", "x"].includes(h),
  );
  const latIndex = headers.findIndex((h) =>
    ["lat", "latitude", "y"].includes(h),
  );
  if (lonIndex === -1 || latIndex === -1) {
    throw new Error("CSV must include lon/lat (or longitude/latitude) columns");
  }
  const features: string[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, delimiter);
    const lon = Number((cells[lonIndex] ?? "").replace(",", "."));
    const lat = Number((cells[latIndex] ?? "").replace(",", "."));
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const properties: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (index !== lonIndex && index !== latIndex && cells[index]) {
        properties[header] = cells[index]!;
      }
    });
    features.push(
      JSON.stringify({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties,
      }),
    );
  }
  return {
    ndjson: features.join("\n") + (features.length ? "\n" : ""),
    count: features.length,
  };
}

export function convertImportText(
  text: string,
  filename: string,
): ConvertedImport {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".csv")) return csvTextToNdjson(text);
  return geoJsonTextToNdjson(text);
}
