/**
 * Noisy-tenant scenario: one tenant saturates the CPU-heavy viewport endpoint
 * while another tenant's own viewport query (and incident reads) are measured.
 * Requires infra + seeded data + identity/operations/geospatial running.
 * Usage: npm run load:noisy
 */
const IDENTITY = process.env.IDENTITY_URL ?? "http://127.0.0.1:4001";
const OPERATIONS = process.env.OPERATIONS_URL ?? "http://127.0.0.1:4002";
const GEOSPATIAL = process.env.GEOSPATIAL_URL ?? "http://127.0.0.1:4005";
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD is required (see .env.example)");
const DURATION_SECONDS = Number(process.env.LOAD_DURATION_SECONDS ?? 8);
const NOISY_WORKERS = Number(process.env.NOISY_WORKERS ?? 8);
const VICTIM_BBOX = "-9,40,-8,42";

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
  const access = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("civitas_access="));
  if (!access) throw new Error("no access cookie");
  const body = (await response.json()) as { tenantId: string };
  return { token: access.slice("civitas_access=".length), tenantId: body.tenantId };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}

interface Measurement {
  p50: number;
  p95: number;
  limited: number;
  errors: number;
  ok: number;
}

async function measure(
  label: string,
  url: string,
  token: string,
  seconds: number,
  concurrency = 1,
): Promise<Measurement> {
  const latencies: number[] = [];
  let limited = 0;
  let errors = 0;
  const deadline = Date.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (Date.now() < deadline) {
        const start = performance.now();
        try {
          const response = await fetch(url, {
            headers: { authorization: `Bearer ${token}` },
          });
          await response.arrayBuffer();
          if (response.status === 429) limited += 1;
          else if (!response.ok) errors += 1;
          else latencies.push(performance.now() - start);
        } catch {
          errors += 1;
        }
      }
    }),
  );
  latencies.sort((a, b) => a - b);
  const result = {
    p50: percentile(latencies, 0.5),
    p95: percentile(latencies, 0.95),
    limited,
    errors,
    ok: latencies.length,
  };
  console.log(
    `${label.padEnd(30)} ok=${String(result.ok).padStart(5)} limited=${String(limited).padStart(5)} errors=${errors} p50=${result.p50.toFixed(1).padStart(7)}ms p95=${result.p95.toFixed(1).padStart(7)}ms`,
  );
  return result;
}

async function api(
  url: string,
  token: string,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
}

async function prepareLayer(session: Session, slug: string, count: number): Promise<string> {
  const created = await api(`${GEOSPATIAL}/layers`, session.token, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug, name: `Noisy test ${slug}` }),
  });
  if (!created.ok) throw new Error(`layer create failed: ${created.status}`);
  const layer = (await created.json()) as { id: string };
  const ndjson =
    Array.from({ length: count }, (_, index) =>
      JSON.stringify({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [-8.7 + (index % 20) * 0.01, 41 + (Math.floor(index / 20) % 400) * 0.001],
        },
        properties: { index },
      }),
    ).join("\n") + "\n";
  const imported = await api(`${GEOSPATIAL}/layers/${layer.id}/imports`, session.token, {
    method: "POST",
    headers: { "content-type": "application/x-ndjson", "x-source-name": "noisy.ndjson" },
    body: ndjson,
  });
  if (!imported.ok) throw new Error(`import failed: ${imported.status}`);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const status = await api(`${GEOSPATIAL}/imports/${((await imported.clone().json()) as { id: string }).id}`, session.token);
    const body = (await status.json()) as { status: string };
    if (body.status === "completed") return layer.id;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("import did not complete");
}

const noisy = await login("riverton.localhost", "admin@riverton.test");
const victim = await login("northport.localhost", "admin@northport.test");
console.log(
  `Noisy tenant ${noisy.tenantId} vs measured tenant ${victim.tenantId}; noisy workers=${NOISY_WORKERS} duration=${DURATION_SECONDS}s bulkhead=${process.env.TENANT_CONCURRENCY_LIMIT ?? "default"}`,
);

const noisyLayersResponse = await api(`${GEOSPATIAL}/layers`, noisy.token);
const noisyLayers = (await noisyLayersResponse.json()) as {
  items: Array<{ id: string; featureCount: number }>;
};
const noisyLayer = [...noisyLayers.items].sort((a, b) => b.featureCount - a.featureCount)[0];
if (!noisyLayer) throw new Error("no noisy layer available");

const victimLayerId = await prepareLayer(victim, `victim-${Date.now()}`, 1000);
console.log(`Prepared victim layer ${victimLayerId} with 1000 features`);

const noisyUrl = `${GEOSPATIAL}/layers/${noisyLayer.id}/features?bbox=${VICTIM_BBOX}&zoom=8&limit=1000`;
const victimUrl = `${GEOSPATIAL}/layers/${victimLayerId}/features?bbox=${VICTIM_BBOX}&zoom=8&limit=1000`;

const baselineViewport = await measure("victim viewport (baseline)", victimUrl, victim.token, DURATION_SECONDS);
const baselineIncidents = await measure("victim incidents (baseline)", `${OPERATIONS}/incidents?limit=20`, victim.token, DURATION_SECONDS, 8);

let stopNoise = false;
let noisyOps = 0;
let noisyLimited = 0;
const noise = Promise.all(
  Array.from({ length: NOISY_WORKERS }, async () => {
    while (!stopNoise) {
      const response = await fetch(noisyUrl, {
        headers: { authorization: `Bearer ${noisy.token}` },
      }).catch(() => undefined);
      if (response?.status === 429) noisyLimited += 1;
      await response?.arrayBuffer().catch(() => undefined);
      noisyOps += 1;
    }
  }),
);

const noisyViewport = await measure("victim viewport (noisy)", victimUrl, victim.token, DURATION_SECONDS);
const noisyIncidents = await measure("victim incidents (noisy)", `${OPERATIONS}/incidents?limit=20`, victim.token, DURATION_SECONDS, 8);
stopNoise = true;
await noise;

console.log(
  `Noisy tenant operations: ${noisyOps} (${noisyLimited} limited)`,
);
console.log(
  `Viewport P95 ${baselineViewport.p95.toFixed(1)}ms -> ${noisyViewport.p95.toFixed(1)}ms (${(noisyViewport.p95 / Math.max(1, baselineViewport.p95)).toFixed(2)}x)`,
);
console.log(
  `Incidents P95 ${baselineIncidents.p95.toFixed(1)}ms -> ${noisyIncidents.p95.toFixed(1)}ms (${(noisyIncidents.p95 / Math.max(1, baselineIncidents.p95)).toFixed(2)}x)`,
);
