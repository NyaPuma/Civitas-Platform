/**
 * Noisy-tenant scenario: one tenant runs heavy work while another tenant's
 * read latency is measured. Requires infra + seeded data + all services.
 * Usage: npm run load:noisy
 */
const IDENTITY = process.env.IDENTITY_URL ?? "http://127.0.0.1:4001";
const OPERATIONS = process.env.OPERATIONS_URL ?? "http://127.0.0.1:4002";
const GEOSPATIAL = process.env.GEOSPATIAL_URL ?? "http://127.0.0.1:4005";
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD is required (see .env.example)");
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY ?? 8);
const DURATION_SECONDS = Number(process.env.LOAD_DURATION_SECONDS ?? 8);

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

async function measureReads(
  label: string,
  session: Session,
  seconds: number,
): Promise<{ p50: number; p95: number; rps: number; limited: number; errors: number }> {
  const latencies: number[] = [];
  let limited = 0;
  let errors = 0;
  const deadline = Date.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (Date.now() < deadline) {
        const start = performance.now();
        try {
          const response = await fetch(`${OPERATIONS}/incidents?limit=20`, {
            headers: { authorization: `Bearer ${session.token}` },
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
    rps: latencies.length / seconds,
    limited,
    errors,
  };
  console.log(
    `${label.padEnd(28)} ok=${String(latencies.length).padStart(5)} limited=${String(limited).padStart(4)} errors=${errors} rps=${result.rps.toFixed(1).padStart(6)} p50=${result.p50.toFixed(1).padStart(7)}ms p95=${result.p95.toFixed(1).padStart(7)}ms`,
  );
  return result;
}

const noisy = await login("riverton.localhost", "admin@riverton.test");
const victim = await login("northport.localhost", "admin@northport.test");
console.log(
  `Noisy tenant ${noisy.tenantId} vs measured tenant ${victim.tenantId}; concurrency=${CONCURRENCY} duration=${DURATION_SECONDS}s`,
);

const baseline = await measureReads("victim reads (baseline)", victim, DURATION_SECONDS);

// Noisy tenant: continuous incident writes plus viewport and tile reads on
// the largest layer it can see.
const layersResponse = await fetch(`${GEOSPATIAL}/layers`, {
  headers: { authorization: `Bearer ${noisy.token}` },
});
const layers = (await layersResponse.json()) as {
  items: Array<{ id: string; featureCount: number }>;
};
const biggest = [...layers.items].sort((a, b) => b.featureCount - a.featureCount)[0];
let noisyOps = 0;
let noisyLimited = 0;
let stopNoise = false;
const noise = (async () => {
  await Promise.all(
    Array.from({ length: 4 }, async (_, worker) => {
      while (!stopNoise) {
        if (worker % 2 === 0) {
          const response = await fetch(`${OPERATIONS}/incidents`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${noisy.token}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              title: `Noisy tenant write ${noisyOps}`,
              type: "other",
              severity: "low",
            }),
          }).catch(() => undefined);
          if (response?.status === 429) noisyLimited += 1;
        } else if (biggest) {
          const response = await fetch(
            `${GEOSPATIAL}/layers/${biggest.id}/features?bbox=-9,40,-8,42&zoom=8&limit=1000`,
            { headers: { authorization: `Bearer ${noisy.token}` } },
          ).catch(() => undefined);
          if (response?.status === 429) noisyLimited += 1;
        }
        noisyOps += 1;
      }
    }),
  );
})();

const underNoise = await measureReads(
  "victim reads (noisy tenant)",
  victim,
  DURATION_SECONDS,
);
stopNoise = true;
await noise;

console.log(
  `Noisy tenant operations issued: ${noisyOps} (${noisyLimited} limited by quota); victim P95 ${baseline.p95.toFixed(1)}ms -> ${underNoise.p95.toFixed(1)}ms (${(underNoise.p95 / Math.max(1, baseline.p95)).toFixed(2)}x), victim limited=${underNoise.limited}`,
);
