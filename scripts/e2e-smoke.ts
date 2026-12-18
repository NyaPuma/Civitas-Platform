/**
 * End-to-end smoke test of the milestone slice against running services.
 * Requires: infra up, migrations + seed applied, identity/operations/realtime/
 * worker running. Usage: node --env-file=.env --import tsx scripts/e2e-smoke.ts
 */
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";

const IDENTITY = process.env.IDENTITY_URL ?? "http://127.0.0.1:4001";
const OPERATIONS = process.env.OPERATIONS_URL ?? "http://127.0.0.1:4002";
const REALTIME_PORT = process.env.REALTIME_PORT ?? "4003";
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
  if (!response.ok) throw new Error(`login failed for ${email}: ${response.status}`);
  const cookies = response.headers.getSetCookie();
  const access = cookies
    .map((cookie) => cookie.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("civitas_access="));
  if (!access) throw new Error("no access cookie");
  const body = (await response.json()) as { tenantId: string };
  return { accessToken: access.slice("civitas_access=".length), tenantId: body.tenantId };
}

async function api(
  path: string,
  session: Session,
  init: RequestInit = {},
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${OPERATIONS}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${session.accessToken}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

interface Client {
  ws: WebSocket;
  next: (timeoutMs?: number) => Promise<Record<string, unknown>>;
  expectNone: (ms: number) => Promise<boolean>;
}

function connectRealtime(host: string, session: Session): Promise<Client> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${REALTIME_PORT}/realtime`, {
      headers: {
        host: `${host}:${REALTIME_PORT}`,
        origin: `http://${host}:3000`,
        cookie: `civitas_access=${session.accessToken}`,
      },
    });
    const queue: Array<Record<string, unknown>> = [];
    const waiters: Array<{
      resolve: (value: Record<string, unknown>) => void;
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
      const client: Client = {
        ws,
        next: (timeoutMs = 8_000) => {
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
        expectNone: async (ms) => {
          try {
            await client.next(ms);
            return false;
          } catch {
            return true;
          }
        },
      };
      resolve(client);
    });
    ws.once("error", reject);
  });
}

const checks: string[] = [];
function pass(name: string) {
  checks.push(`PASS ${name}`);
  console.log(`PASS ${name}`);
}

const riverton = await login("riverton.localhost", "admin@riverton.test");
const northport = await login("northport.localhost", "admin@northport.test");
pass("both tenant admins authenticated on their own hosts");

const rivertonSocket = await connectRealtime("riverton.localhost", riverton);
if ((await rivertonSocket.next()).type !== "ready") throw new Error("no ready frame");
rivertonSocket.ws.send(JSON.stringify({ type: "subscribe", topic: "operational-feed" }));
if ((await rivertonSocket.next()).type !== "subscribed") throw new Error("subscribe failed");

const northportSocket = await connectRealtime("northport.localhost", northport);
await northportSocket.next();
northportSocket.ws.send(JSON.stringify({ type: "subscribe", topic: "operational-feed" }));
await northportSocket.next();
pass("authorized realtime subscriptions established");

const created = await api("/incidents", riverton, {
  method: "POST",
  body: JSON.stringify({
    title: `E2E riverton ${randomUUID().slice(0, 8)}`,
    type: "flood",
    severity: "high",
  }),
});
if (created.status !== 201) throw new Error(`create failed: ${created.status}`);
const incident = created.body as { id: string };
pass("incident created for riverton");

const liveEvent = await rivertonSocket.next();
if (liveEvent.type !== "event" || liveEvent.resourceId !== incident.id) {
  throw new Error(`unexpected realtime event: ${JSON.stringify(liveEvent)}`);
}
pass("event flowed outbox -> JetStream -> worker -> Redis -> WebSocket for riverton");

if (!(await northportSocket.expectNone(500))) throw new Error("northport received a riverton event");
pass("northport socket did not receive the riverton event");

const crossRead = await api(`/incidents/${incident.id}`, northport);
if (crossRead.status !== 404) throw new Error(`cross-tenant read status ${crossRead.status}`);
pass("cross-tenant read by id rejected (404)");

const northportList = await api("/incidents?limit=100", northport);
const listBody = northportList.body as { items: Array<{ id: string }> };
if (listBody.items.some((item) => item.id === incident.id)) {
  throw new Error("cross-tenant leak in list");
}
pass("northport list does not contain riverton records");

const northCreated = await api("/incidents", northport, {
  method: "POST",
  body: JSON.stringify({ title: "E2E northport incident", type: "fire", severity: "low" }),
});
if (northCreated.status !== 201) throw new Error("northport create failed");
const northEvent = await northportSocket.next();
if (northEvent.type !== "event") throw new Error("northport did not receive its event");
if (!(await rivertonSocket.expectNone(500))) throw new Error("riverton received a northport event");
pass("tenant-scoped delivery in both directions");

rivertonSocket.ws.close();
northportSocket.ws.close();
console.log(`\n${checks.length} checks passed`);
