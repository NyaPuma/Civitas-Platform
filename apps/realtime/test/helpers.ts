import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { createTestKeys, type TestKeys } from "@civitas/testing";
import { createRedisClient, type RedisClient } from "@civitas/service-kit";
import { buildRealtimeApp, type RealtimeApp } from "../src/app.ts";
import type { RealtimeConfig } from "../src/config.ts";

export const redisUrl = process.env.REDIS_URL;
export const integrationEnabled = Boolean(redisUrl);

export interface RealtimeTestContext {
  built: RealtimeApp;
  keys: TestKeys;
  port: number;
  redis: RedisClient;
  tenantA: string;
  tenantB: string;
  hostA: string;
  hostB: string;
}

export interface RealtimeTestContextOverrides {
  maxConnectionsPerTenant?: number;
  maxAnonConnectionsPerTenant?: number;
}

export async function createRealtimeTestContext(
  overrides: RealtimeTestContextOverrides = {},
): Promise<RealtimeTestContext> {
  const keys = await createTestKeys();
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const hostA = "alpha.test";
  const hostB = "beta.test";
  const config: RealtimeConfig = {
    port: 0,
    redisUrl: redisUrl!,
    publicKeyBase64: keys.publicKeyBase64,
    identityUrl: "http://127.0.0.1:1",
    allowedOrigins: ["http://*.test:3000"],
    trustProxy: false,
    maxConnectionsPerTenant: overrides.maxConnectionsPerTenant ?? 5,
    maxAnonConnectionsPerTenant: overrides.maxAnonConnectionsPerTenant ?? 200,
    heartbeatSeconds: 30,
  };
  const built = await buildRealtimeApp({
    config,
    resolveTenant: async (host) => {
      if (host === hostA) return { tenantId: tenantA, status: "active" };
      if (host === hostB) return { tenantId: tenantB, status: "active" };
      if (host === "suspended.test") return { tenantId: tenantA, status: "suspended" };
      return null;
    },
    logLevel: "silent",
  });
  await built.app.listen({ port: 0, host: "127.0.0.1" });
  const address = built.app.server.address();
  if (!address || typeof address === "string") throw new Error("No address");
  const redis = createRedisClient(redisUrl!);
  redis.on("error", () => undefined);
  await redis.connect();
  return { built, keys, port: address.port, redis, tenantA, tenantB, hostA, hostB };
}

type ServerMessage = Record<string, unknown>;

export interface SocketClient {
  ws: WebSocket;
  next: (timeoutMs?: number) => Promise<ServerMessage>;
  expectNone: (ms: number) => Promise<boolean>;
  send: (message: unknown) => void;
  sendRaw: (data: string) => void;
  close: () => void;
}

export interface ConnectOptions {
  host: string;
  origin?: string;
  token?: string;
}

/** Connects and buffers server messages from the first frame, avoiding races. */
export function connect(options: ConnectOptions, port: number): Promise<SocketClient> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: options.host };
    if (options.origin) headers.origin = options.origin;
    if (options.token) headers.cookie = `civitas_access=${options.token}`;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/realtime`, { headers });
    const queue: ServerMessage[] = [];
    const waiters: Array<{
      resolve: (message: ServerMessage) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];

    ws.on("message", (data) => {
      let parsed: ServerMessage;
      try {
        parsed = JSON.parse(data.toString()) as ServerMessage;
      } catch {
        return;
      }
      const waiter = waiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(parsed);
      } else {
        queue.push(parsed);
      }
    });

    ws.once("open", () => {
      const client: SocketClient = {
        ws,
        next: (timeoutMs = 5_000) => {
          const queued = queue.shift();
          if (queued) return Promise.resolve(queued);
          return new Promise<ServerMessage>((resolveNext, rejectNext) => {
            const waiter = {
              resolve: resolveNext,
              reject: rejectNext,
              timer: setTimeout(() => {
                const index = waiters.indexOf(waiter);
                if (index >= 0) waiters.splice(index, 1);
                rejectNext(new Error("timed out waiting for a message"));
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
        send: (message) => ws.send(JSON.stringify(message)),
        sendRaw: (data) => ws.send(data),
        close: () => ws.close(),
      };
      resolve(client);
    });
    ws.once("error", reject);
    ws.once("unexpected-response", (_request, response) => {
      reject(new Error(`handshake rejected: ${response.statusCode}`));
    });
  });
}
