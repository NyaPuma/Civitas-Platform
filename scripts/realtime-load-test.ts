/**
 * WebSocket fan-out load test: many tenant sockets receiving live events.
 * Requires infra + seeded data + all services running.
 * Usage: npm run load:realtime
 */
import { WebSocket } from "ws";

const IDENTITY = process.env.IDENTITY_URL ?? "http://127.0.0.1:4001";
const OPERATIONS = process.env.OPERATIONS_URL ?? "http://127.0.0.1:4002";
const REALTIME_PORTS = (process.env.REALTIME_PORTS ?? process.env.REALTIME_PORT ?? "4003")
  .split(",")
  .map((port) => port.trim())
  .filter(Boolean);
const SOCKETS = Number(process.env.WS_SOCKETS ?? 100);
const EVENTS = Number(process.env.WS_EVENTS ?? 20);
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD is required (see .env.example)");

interface Session {
  accessToken: string;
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
  return { accessToken: access.slice("civitas_access=".length), tenantId: body.tenantId };
}

interface Client {
  ws: WebSocket;
  port: string;
  next: (timeoutMs?: number) => Promise<Record<string, unknown>>;
}

function connectRealtime(
  host: string,
  session: Session,
  port: string,
): Promise<Client> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/realtime`, {
      headers: {
        host: `${host}:${port}`,
        origin: `http://${host}:3000`,
        cookie: `civitas_access=${session.accessToken}`,
      },
    });
    const queue: Array<Record<string, unknown>> = [];
    const waiters: Array<{
      resolve: (message: Record<string, unknown>) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];
    ws.on("message", (data) => {
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      const waiter = waiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else {
        queue.push(message);
      }
    });
    ws.once("open", () => {
      resolve({
        ws,
        port: "",
        next: (timeoutMs = 10_000) => {
          const queued = queue.shift();
          if (queued) return Promise.resolve(queued);
          return new Promise((resolveNext, rejectNext) => {
            const waiter = {
              resolve: resolveNext,
              reject: rejectNext,
              timer: setTimeout(() => {
                const index = waiters.indexOf(waiter);
                if (index >= 0) waiters.splice(index, 1);
                rejectNext(new Error("timed out waiting for realtime message"));
              }, timeoutMs),
            };
            waiters.push(waiter);
          });
        },
      });
    });
    ws.once("error", reject);
  });
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}

const session = await login("riverton.localhost", "admin@riverton.test");
console.log(
  `Realtime load test: ${SOCKETS} sockets, ${EVENTS} events, tenant ${session.tenantId}`,
);

const clients: Client[] = [];
const perPort = new Map<string, number>();
const connectStarted = performance.now();
for (let index = 0; index < SOCKETS; index += 1) {
  const port = REALTIME_PORTS[index % REALTIME_PORTS.length]!;
  const client = await connectRealtime("riverton.localhost", session, port);
  await client.next(); // ready
  client.ws.send(JSON.stringify({ type: "subscribe", topic: "operational-feed" }));
  await client.next(); // subscribed
  client.port = port;
  clients.push(client);
  perPort.set(port, (perPort.get(port) ?? 0) + 1);
}
const connectMs = performance.now() - connectStarted;
console.log(
  `Connected and subscribed ${SOCKETS} sockets across ${REALTIME_PORTS.length} gateway(s) in ${connectMs.toFixed(0)} ms (${(SOCKETS / (connectMs / 1000)).toFixed(1)} sockets/s): ${[...perPort.entries()].map(([port, count]) => `:${port}=${count}`).join(" ")}`,
);

const latencies: number[] = [];
const perEvent = new Map<string, number[]>();
const deliveriesByPort = new Map<string, number>();
let missing = 0;

// Collectors start before events are created so queued messages are not
// mistaken for slow delivery.
const collection = Promise.all(
  clients.map(async (client) => {
    const seen = new Set<string>();
    const deadline = Date.now() + 30_000;
    while (seen.size < EVENTS && Date.now() < deadline) {
      try {
        const message = await client.next(deadline - Date.now());
        const eventKey = String(message.eventId ?? "");
        if (message.type !== "event" || !eventKey || seen.has(eventKey)) continue;
        seen.add(eventKey);
        const occurredAt = Date.parse(String(message.occurredAt));
        const latency = Date.now() - occurredAt;
        latencies.push(latency);
        deliveriesByPort.set(client.port, (deliveriesByPort.get(client.port) ?? 0) + 1);
        const list = perEvent.get(eventKey) ?? [];
        list.push(latency);
        perEvent.set(eventKey, list);
      } catch {
        break;
      }
    }
    missing += EVENTS - seen.size;
  }),
);

const createStarted = Date.now();
for (let index = 0; index < EVENTS; index += 1) {
  const response = await fetch(`${OPERATIONS}/incidents`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${session.accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      title: `Fan-out event ${index}`,
      type: "fire",
      severity: "low",
    }),
  });
  if (!response.ok) throw new Error(`incident create failed: ${response.status}`);
  await new Promise((resolve) => setTimeout(resolve, 150));
}
console.log(
  `Created ${EVENTS} events in ${Date.now() - createStarted} ms; measuring from each event's occurredAt`,
);
await collection;

for (const client of clients) client.ws.close();
console.log(
  `Deliveries per gateway: ${[...deliveriesByPort.entries()].map(([port, count]) => `:${port}=${count}`).join(" ")}`,
);

latencies.sort((a, b) => a - b);
const expected = SOCKETS * EVENTS;
console.log(
  `Deliveries: ${latencies.length}/${expected} received, ${missing} missing, errors ${expected - latencies.length - missing}`,
);
console.log(
  `Delivery latency from occurredAt: p50=${percentile(latencies, 0.5)}ms p95=${percentile(latencies, 0.95)}ms p99=${percentile(latencies, 0.99)}ms max=${latencies[latencies.length - 1] ?? 0}ms`,
);
const byOccurrence = [...perEvent.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, list], index) => `${index + 1}:${percentile(list.sort((a, b) => a - b), 0.5)}ms`);
console.log(`Median latency by event order: ${byOccurrence.join(" ")}`);
