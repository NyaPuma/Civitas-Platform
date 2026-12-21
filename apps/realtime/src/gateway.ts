import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import type { FastifyBaseLogger } from "fastify";
import { WebSocket, WebSocketServer } from "ws";
import {
  realtimeClientMessageSchema,
  realtimeNotificationSchema,
  TOPIC_PERMISSIONS,
} from "@civitas/contracts";
import type { MetricsRegistry } from "@civitas/observability";
import type { RedisClient, TokenVerifier } from "@civitas/service-kit";
import { ACCESS_COOKIE, cookieValue } from "@civitas/service-kit";
import {
  isAllowedOrigin,
  normalizeHost,
  parseRealtimeChannel,
  requestHost,
  tenantRoom,
  type TenantResolver,
} from "@civitas/tenancy";
import type { RealtimeConfig } from "./config.ts";
import { LocalRooms, type SocketMeta } from "./rooms.ts";

const MAX_BUFFERED_BYTES = 1024 * 1024;
const RATE_WINDOW_MS = 10_000;
const MAX_MESSAGES_PER_WINDOW = 30;
const MAX_RATE_VIOLATIONS = 3;

const STATUS_TEXT: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  429: "Too Many Requests",
  503: "Service Unavailable",
};

export interface GatewayOptions {
  server: Server;
  config: RealtimeConfig;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  redis: RedisClient;
  metrics: MetricsRegistry;
  logger: FastifyBaseLogger;
}

export interface Gateway {
  rooms: LocalRooms;
  close: () => Promise<void>;
}

export async function startRealtimeGateway(
  options: GatewayOptions,
): Promise<Gateway> {
  const { config, verifyToken, resolveTenant, metrics, logger } = options;
  const rooms = new LocalRooms();
  const connectionsByTenant = new Map<string, number>();
  const anonConnectionsByTenant = new Map<string, number>();

  const handshakes = metrics.counter(
    "realtime_handshakes_total",
    "WebSocket handshakes by result",
  );
  const connections = metrics.gauge(
    "realtime_connections",
    "Currently connected WebSocket clients",
  );
  const delivered = metrics.counter(
    "realtime_events_delivered_total",
    "Realtime events delivered to sockets by topic",
  );
  const dropped = metrics.counter(
    "realtime_events_dropped_total",
    "Realtime events dropped for slow consumers",
  );
  const inbound = metrics.counter(
    "realtime_messages_in_total",
    "Inbound WebSocket frames by outcome",
  );

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024,
    perMessageDeflate: false,
    clientTracking: true,
  });

  function reject(socket: Duplex, status: number, message: string): void {
    const text = STATUS_TEXT[status] ?? "Error";
    socket.write(
      `HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`,
    );
    socket.destroy();
  }

  function originHostMatches(origin: string, host: string): boolean {
    try {
      return normalizeHost(new URL(origin).host) === host;
    } catch {
      return false;
    }
  }

  function send(ws: WebSocket, message: unknown): boolean {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      dropped.inc({ reason: "slow_consumer" });
      ws.terminate();
      return false;
    }
    ws.send(JSON.stringify(message));
    return true;
  }

  function sendError(ws: WebSocket, code: string, message: string): void {
    send(ws, { type: "error", code, message });
  }

  function withinRateLimit(ws: WebSocket, meta: SocketMeta): boolean {
    const now = Date.now();
    if (now - meta.rateWindowStart >= RATE_WINDOW_MS) {
      meta.rateWindowStart = now;
      meta.rateCount = 0;
    }
    meta.rateCount += 1;
    if (meta.rateCount <= MAX_MESSAGES_PER_WINDOW) return true;
    meta.rateViolations += 1;
    inbound.inc({ outcome: "rate_limited" });
    if (meta.rateViolations >= MAX_RATE_VIOLATIONS) {
      ws.close(4429, "rate limit exceeded");
      return false;
    }
    sendError(ws, "rate_limited", "Too many messages");
    return false;
  }

  function onConnection(
    ws: WebSocket,
    input: {
      tenantId: string;
      userId: string;
      anonymous: boolean;
      permissions: readonly string[];
      expiresAt: number;
    },
  ): void {
    const meta: SocketMeta = {
      tenantId: input.tenantId,
      userId: input.userId,
      anonymous: input.anonymous,
      permissions: input.permissions,
      topics: new Set(),
      isAlive: true,
      expiresAt: input.expiresAt,
      rateWindowStart: Date.now(),
      rateCount: 0,
      rateViolations: 0,
    };
    rooms.add(ws, meta);
    const quotaMap = input.anonymous
      ? anonConnectionsByTenant
      : connectionsByTenant;
    quotaMap.set(input.tenantId, (quotaMap.get(input.tenantId) ?? 0) + 1);
    connections.add(1);
    send(ws, {
      type: "ready",
      tenantId: input.tenantId,
      userId: input.userId,
      anonymous: input.anonymous,
    });

    // Anonymous connections have no session to expire; the heartbeat and
    // idle checks still apply.
    const expiry = input.anonymous
      ? null
      : setTimeout(
          () => {
            send(ws, { type: "session-expired" });
            ws.close(4401, "session expired");
          },
          Math.max(0, input.expiresAt - Date.now()),
        );
    expiry?.unref();

    ws.on("pong", () => {
      meta.isAlive = true;
    });

    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        inbound.inc({ outcome: "binary_rejected" });
        ws.close(1003, "text frames only");
        return;
      }
      if (!withinRateLimit(ws, meta)) return;
      let message;
      try {
        message = realtimeClientMessageSchema.parse(
          JSON.parse(data.toString("utf8")),
        );
      } catch {
        inbound.inc({ outcome: "invalid" });
        sendError(ws, "invalid_message", "Invalid message");
        return;
      }
      inbound.inc({ outcome: message.type });
      switch (message.type) {
        case "ping":
          send(ws, { type: "pong" });
          break;
        case "subscribe": {
          if (meta.anonymous && message.topic !== "public-map") {
            sendError(ws, "forbidden", "Missing permission for topic");
            break;
          }
          const permission = TOPIC_PERMISSIONS[message.topic];
          if (permission !== null && !meta.permissions.includes(permission)) {
            sendError(ws, "forbidden", "Missing permission for topic");
            break;
          }
          if (!meta.topics.has(message.topic)) {
            meta.topics.add(message.topic);
            rooms.join(ws, tenantRoom(meta.tenantId, message.topic));
          }
          send(ws, { type: "subscribed", topic: message.topic });
          break;
        }
        case "unsubscribe":
          rooms.leave(ws, tenantRoom(meta.tenantId, message.topic));
          meta.topics.delete(message.topic);
          send(ws, { type: "unsubscribed", topic: message.topic });
          break;
      }
    });

    ws.on("close", () => {
      if (expiry) clearTimeout(expiry);
      rooms.remove(ws);
      connections.add(-1);
      const quotaMap = input.anonymous
        ? anonConnectionsByTenant
        : connectionsByTenant;
      const remaining = (quotaMap.get(input.tenantId) ?? 1) - 1;
      if (remaining <= 0) quotaMap.delete(input.tenantId);
      else quotaMap.set(input.tenantId, remaining);
    });

    ws.on("error", (error) => {
      logger.warn({ err: error }, "realtime socket error");
    });
  }

  async function handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    let pathname: string | null = null;
    try {
      pathname = new URL(req.url ?? "/", "http://placeholder").pathname;
    } catch {
      pathname = null;
    }
    if (pathname !== "/realtime") {
      handshakes.inc({ result: "not_found" });
      return reject(socket, 404, "Not Found");
    }
    const host = requestHost({
      host: req.headers.host,
      forwardedHost: req.headers["x-forwarded-host"] as string | undefined,
      trustProxy: config.trustProxy,
    });
    if (!host) {
      handshakes.inc({ result: "unknown_host" });
      return reject(socket, 404, "Unknown host");
    }
    const origin = req.headers.origin;
    if (
      !origin ||
      !isAllowedOrigin(origin, config.allowedOrigins) ||
      !originHostMatches(origin, host)
    ) {
      handshakes.inc({ result: "origin_rejected" });
      return reject(socket, 403, "Origin not allowed");
    }
    // The tenant always comes from the host (fail closed on unknown hosts),
    // for authenticated and anonymous connections alike.
    let tenant;
    try {
      tenant = await resolveTenant(host);
    } catch (error) {
      logger.warn({ err: error, host }, "tenant resolution failed");
      handshakes.inc({ result: "tenant_unavailable" });
      return reject(socket, 503, "Tenant resolution unavailable");
    }
    if (!tenant) {
      handshakes.inc({ result: "unknown_tenant" });
      return reject(socket, 404, "Unknown tenant");
    }
    if (tenant.status !== "active") {
      handshakes.inc({ result: "tenant_suspended" });
      return reject(socket, 403, "Tenant is not active");
    }
    const token = cookieValue(req.headers.cookie, ACCESS_COOKIE);
    if (!token) {
      // No access cookie: anonymous public-map connection for this host's
      // tenant only, counted against the separate anonymous quota. A present
      // but invalid token below still fails closed instead of downgrading.
      if (
        (anonConnectionsByTenant.get(tenant.tenantId) ?? 0) >=
        config.maxAnonConnectionsPerTenant
      ) {
        handshakes.inc({ result: "quota_exceeded" });
        return reject(socket, 429, "Connection quota exceeded");
      }
      handshakes.inc({ result: "anonymous" });
      wss.handleUpgrade(req, socket, head, (ws) => {
        onConnection(ws, {
          tenantId: tenant.tenantId,
          userId: "",
          anonymous: true,
          permissions: [],
          expiresAt: Number.POSITIVE_INFINITY,
        });
      });
      return;
    }
    let claims;
    try {
      claims = await verifyToken(token);
    } catch {
      handshakes.inc({ result: "invalid_token" });
      return reject(socket, 401, "Unauthorized");
    }
    if (tenant.tenantId !== claims.tid) {
      handshakes.inc({ result: "tenant_mismatch" });
      return reject(socket, 403, "Tenant mismatch");
    }
    if (
      (connectionsByTenant.get(claims.tid) ?? 0) >=
      config.maxConnectionsPerTenant
    ) {
      handshakes.inc({ result: "quota_exceeded" });
      return reject(socket, 429, "Connection quota exceeded");
    }
    handshakes.inc({ result: "ok" });
    wss.handleUpgrade(req, socket, head, (ws) => {
      onConnection(ws, {
        tenantId: claims.tid,
        userId: claims.sub,
        anonymous: false,
        permissions: claims.perms,
        expiresAt: claims.exp * 1000,
      });
    });
  }

  const upgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    handleUpgrade(req, socket, head).catch((error: unknown) => {
      logger.error({ err: error }, "realtime upgrade failed");
      reject(socket, 503, "Service Unavailable");
    });
  };
  options.server.on("upgrade", upgradeListener);

  const subscriber = options.redis.duplicate();
  subscriber.on("error", (error) => {
    logger.warn({ err: error }, "realtime subscriber error");
  });
  await subscriber.connect();
  await subscriber.pSubscribe("civitas:rt:*", (message, channel) => {
    const tenantId = parseRealtimeChannel(channel);
    if (!tenantId) return;
    let notification;
    try {
      notification = realtimeNotificationSchema.parse(JSON.parse(message));
    } catch {
      logger.warn({ channel }, "discarded invalid realtime notification");
      return;
    }
    const members = rooms.members(tenantRoom(tenantId, notification.topic));
    if (!members || members.size === 0) return;
    for (const ws of members) {
      const meta = rooms.meta(ws);
      if (!meta || meta.tenantId !== tenantId) continue;
      if (send(ws, { type: "event", ...notification })) {
        delivered.inc({ topic: notification.topic });
      }
    }
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const meta = rooms.meta(ws);
      if (!meta) continue;
      if (!meta.isAlive) {
        ws.terminate();
        continue;
      }
      meta.isAlive = false;
      ws.ping();
    }
  }, config.heartbeatSeconds * 1000);

  return {
    rooms,
    close: async () => {
      clearInterval(heartbeat);
      options.server.off("upgrade", upgradeListener);
      try {
        await subscriber.pUnsubscribe();
        await subscriber.quit();
      } catch {
        subscriber.destroy();
      }
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
