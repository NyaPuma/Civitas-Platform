/**
 * Mixed-workload fairness test at production-like rates: both tenants stay
 * inside their per-tenant quota while one runs a heavier mix. Measures the
 * lighter tenant's latency per endpoint with and without the heavier tenant.
 * Requires infra + seeded data + identity/operations/geospatial running.
 * Usage: npm run load:fairness
 */
const IDENTITY = process.env.IDENTITY_URL ?? "http://127.0.0.1:4001";
const OPERATIONS = process.env.OPERATIONS_URL ?? "http://127.0.0.1:4002";
const GEOSPATIAL = process.env.GEOSPATIAL_URL ?? "http://127.0.0.1:4005";
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD is required (see .env.example)");
const DURATION_SECONDS = Number(process.env.FAIRNESS_DURATION ?? 15);
const NOISY_RATE = Number(process.env.NOISY_RATE ?? 9);
const VICTIM_RATE = Number(process.env.VICTIM_RATE ?? 4);
const BBOX = "-9,40,-8,42";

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

async function api(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
}

async function prepareLayer(session: Session, slug: string, count: number): Promise<string> {
  const created = await api(`${GEOSPATIAL}/layers`, session.token, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug, name: `Fairness ${slug}` }),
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
    headers: { "content-type": "application/x-ndjson", "x-source-name": "fairness.ndjson" },
    body: ndjson,
  });
  if (!imported.ok) throw new Error(`import failed: ${imported.status}`);
  const job = (await imported.json()) as { id: string };
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const status = await api(`${GEOSPATIAL}/imports/${job.id}`, session.token);
    if (((await status.json()) as { status: string }).status === "completed") {
      return layer.id;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("import did not complete");
}

interface Task {
  endpoint: string;
  weight: number;
  run: () => Promise<Response>;
}

interface Sample {
  endpoint: string;
  ms: number;
  ok: boolean;
  limited: boolean;
}

function tasksFor(session: Session, layerId: string): Task[] {
  const viewport = `${GEOSPATIAL}/layers/${layerId}/features?bbox=${BBOX}&zoom=8&limit=1000`;
  return [
    {
      endpoint: "incidents.list",
      weight: 0.5,
      run: () => api(`${OPERATIONS}/incidents?limit=20`, session.token),
    },
    {
      endpoint: "layers.viewport",
      weight: 0.3,
      run: () => api(viewport, session.token),
    },
    {
      endpoint: "layers.tile",
      weight: 0.1,
      run: () => api(`${GEOSPATIAL}/layers/${layerId}/tiles/10/487/374`, session.token),
    },
    {
      endpoint: "incidents.create",
      weight: 0.1,
      run: () =>
        api(`${OPERATIONS}/incidents`, session.token, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "Fairness write", type: "other", severity: "low" }),
        }),
    },
  ];
}

async function runWorkload(
  tasks: Task[],
  ratePerSecond: number,
  seconds: number,
  collect?: (sample: Sample) => void,
): Promise<void> {
  let stop = false;
  const loops = tasks.map(async (task) => {
    const interval = 1000 / (ratePerSecond * task.weight);
    while (!stop) {
      const started = Date.now();
      const start = performance.now();
      try {
        const response = await task.run();
        await response.arrayBuffer();
        collect?.({
          endpoint: task.endpoint,
          ms: performance.now() - start,
          ok: response.ok,
          limited: response.status === 429,
        });
      } catch {
        collect?.({
          endpoint: task.endpoint,
          ms: performance.now() - start,
          ok: false,
          limited: false,
        });
      }
      const elapsed = Date.now() - started;
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, interval - elapsed)));
    }
  });
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  stop = true;
  await Promise.all(loops);
}

function report(label: string, samples: Sample[]): Record<string, number> {
  console.log(label);
  const summary: Record<string, number> = {};
  for (const endpoint of [...new Set(samples.map((sample) => sample.endpoint))]) {
    const all = samples.filter((sample) => sample.endpoint === endpoint);
    const allowed = all.filter((sample) => sample.ok).map((sample) => sample.ms).sort((a, b) => a - b);
    const limited = all.filter((sample) => sample.limited).length;
    const errors = all.filter((sample) => !sample.ok && !sample.limited).length;
    const p95 = percentile(allowed, 0.95);
    summary[endpoint] = p95;
    console.log(
      `  ${endpoint.padEnd(18)} ok=${String(allowed.length).padStart(4)} limited=${String(limited).padStart(3)} errors=${errors} p50=${percentile(allowed, 0.5).toFixed(1).padStart(7)}ms p95=${p95.toFixed(1).padStart(7)}ms`,
    );
  }
  return summary;
}

const noisy = await login("riverton.localhost", "admin@riverton.test");
const victim = await login("northport.localhost", "admin@northport.test");
console.log(
  `Fairness test: victim ${VICTIM_RATE} req/s, noisy ${NOISY_RATE} req/s, ${DURATION_SECONDS}s per phase, quota ${process.env.RATE_LIMIT_HTTP_PER_MINUTE ?? "default 600"}/min`,
);
const victimLayer = await prepareLayer(victim, `fair-victim-${Date.now()}`, 1000);
const noisyLayers = await api(`${GEOSPATIAL}/layers`, noisy.token);
const noisyLayer = ((await noisyLayers.json()) as { items: Array<{ id: string; featureCount: number }> }).items.sort(
  (a, b) => b.featureCount - a.featureCount,
)[0];
if (!noisyLayer) throw new Error("no noisy layer available");

const baselineSamples: Sample[] = [];
await runWorkload(tasksFor(victim, victimLayer), VICTIM_RATE, DURATION_SECONDS, (sample) =>
  baselineSamples.push(sample),
);
const baseline = report("Victim alone (baseline):", baselineSamples);

const noisySamples: Sample[] = [];
const victimSamples: Sample[] = [];
const noisyRun = runWorkload(tasksFor(noisy, noisyLayer.id), NOISY_RATE, DURATION_SECONDS, (sample) =>
  noisySamples.push(sample),
);
await runWorkload(tasksFor(victim, victimLayer), VICTIM_RATE, DURATION_SECONDS, (sample) =>
  victimSamples.push(sample),
);
await noisyRun;
const underLoad = report("Victim with noisy tenant:", victimSamples);
report("Noisy tenant workload:", noisySamples);

for (const endpoint of Object.keys(baseline)) {
  const before = baseline[endpoint] ?? 0;
  const after = underLoad[endpoint] ?? 0;
  console.log(
    `${endpoint.padEnd(18)} P95 ${before.toFixed(1)}ms -> ${after.toFixed(1)}ms (${(after / Math.max(1, before)).toFixed(2)}x)`,
  );
}
