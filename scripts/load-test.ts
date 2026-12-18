/**
 * First load test for the milestone slice. Requires infra + seeded data + all
 * services running. Usage: npm run load:test
 */
const IDENTITY = process.env.IDENTITY_URL ?? "http://127.0.0.1:4001";
const OPERATIONS = process.env.OPERATIONS_URL ?? "http://127.0.0.1:4002";
const GEOSPATIAL = process.env.GEOSPATIAL_URL ?? "http://127.0.0.1:4005";
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD is required (see .env.example)");
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY ?? 16);
const DURATION_SECONDS = Number(process.env.LOAD_DURATION_SECONDS ?? 10);
const FEATURE_COUNT = Number(process.env.LOAD_FEATURES ?? 1000);

interface Session {
  token: string;
  tenantId: string;
}

async function login(host: string, email: string): Promise<Session> {
  const response = await fetch(`${IDENTITY}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-host": host },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!response.ok) throw new Error(`login failed: ${response.status}`);
  const cookies = response.headers.getSetCookie();
  const access = cookies
    .map((cookie) => cookie.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("civitas_access="));
  if (!access) throw new Error("no access cookie");
  const body = (await response.json()) as { tenantId: string };
  return {
    token: access.slice("civitas_access=".length),
    tenantId: body.tenantId,
  };
}

interface Sample {
  ms: number;
  ok: boolean;
}

async function measure(url: string, token: string): Promise<Sample> {
  const start = performance.now();
  try {
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${token}` },
    });
    await response.arrayBuffer();
    return { ms: performance.now() - start, ok: response.ok };
  } catch {
    return { ms: performance.now() - start, ok: false };
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
  return sorted[index] ?? 0;
}

async function runScenario(name: string, url: string, token: string): Promise<void> {
  const samples: Sample[] = [];
  const deadline = Date.now() + DURATION_SECONDS * 1000;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (Date.now() < deadline) {
        samples.push(await measure(url, token));
      }
    }),
  );
  const latencies = samples
    .map((sample) => sample.ms)
    .sort((a, b) => a - b);
  const errors = samples.filter((sample) => !sample.ok).length;
  console.log(
    `${name.padEnd(30)} n=${String(samples.length).padStart(5)} rps=${(samples.length / DURATION_SECONDS).toFixed(1).padStart(6)} p50=${percentile(latencies, 0.5).toFixed(1).padStart(7)}ms p95=${percentile(latencies, 0.95).toFixed(1).padStart(7)}ms p99=${percentile(latencies, 0.99).toFixed(1).padStart(7)}ms errors=${errors}`,
  );
}

async function api(
  url: string,
  token: string,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
}

const session = await login("riverton.localhost", "admin@riverton.test");
console.log(
  `Load test: concurrency=${CONCURRENCY} duration=${DURATION_SECONDS}s features=${FEATURE_COUNT}, tenant ${session.tenantId}`,
);

// Prepare a realistic layer through the real streaming import pipeline.
const layerResponse = await api(`${GEOSPATIAL}/layers`, session.token, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    slug: `load-${Date.now()}`,
    name: "Load test layer",
    category: "operational",
  }),
});
if (!layerResponse.ok) {
  throw new Error(`layer creation failed: ${layerResponse.status} ${await layerResponse.text()}`);
}
const layer = (await layerResponse.json()) as { id: string };
const ndjson =
  Array.from({ length: FEATURE_COUNT }, (_, index) =>
    JSON.stringify({
      type: "Feature",
      geometry: {
        type: index % 5 === 0 ? "LineString" : "Point",
        coordinates:
          index % 5 === 0
            ? [
                [-8.7 + (index % 20) * 0.01, 41.0 + (Math.floor(index / 20) % 400) * 0.001],
                [-8.69 + (index % 20) * 0.01, 41.01 + (Math.floor(index / 20) % 400) * 0.001],
              ]
            : [-8.7 + (index % 20) * 0.01, 41.0 + (Math.floor(index / 20) % 400) * 0.001],
      },
      properties: { index },
    }),
  ).join("\n") + "\n";
const importStarted = performance.now();
const importResponse = await api(
  `${GEOSPATIAL}/layers/${layer.id}/imports`,
  session.token,
  {
    method: "POST",
    headers: {
      "content-type": "application/x-ndjson",
      "x-source-name": "load.ndjson",
    },
    body: ndjson,
  },
);
if (!importResponse.ok) {
  throw new Error(`import failed: ${importResponse.status} ${await importResponse.text()}`);
}
const job = (await importResponse.json()) as { id: string };
let imported = 0;
for (let attempt = 0; attempt < 600; attempt += 1) {
  const statusResponse = await api(
    `${GEOSPATIAL}/imports/${job.id}`,
    session.token,
  );
  const status = (await statusResponse.json()) as {
    status: string;
    importedFeatures: number;
    rejectedFeatures: number;
  };
  if (status.status === "completed") {
    imported = status.importedFeatures;
    console.log(
      `Prepared layer ${layer.id} with ${imported} imported features in ${((performance.now() - importStarted) / 1000).toFixed(1)}s (${Math.round((imported / (performance.now() - importStarted)) * 1000)} features/s)`,
    );
    break;
  }
  if (status.status === "failed") throw new Error("import failed");
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (imported === 0) throw new Error("import did not complete; is the worker running?");

const bbox = "-8.8,41.0,-8.5,41.3";
await runScenario("GET /incidents", `${OPERATIONS}/incidents?limit=20`, session.token);
await runScenario("GET /layers", `${GEOSPATIAL}/layers`, session.token);
await runScenario(
  "GET viewport features",
  `${GEOSPATIAL}/layers/${layer.id}/features?bbox=${bbox}&zoom=10&limit=500`,
  session.token,
);
await runScenario(
  "GET vector tile",
  `${GEOSPATIAL}/layers/${layer.id}/tiles/12/1950/1534`,
  session.token,
);
