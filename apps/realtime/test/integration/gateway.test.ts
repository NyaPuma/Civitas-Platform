import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { realtimeChannel } from "@civitas/tenancy";
import {
  connect,
  createRealtimeTestContext,
  integrationEnabled,
  type RealtimeTestContext,
  type SocketClient,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("realtime gateway", () => {
  let ctx: RealtimeTestContext;
  const sockets: SocketClient[] = [];

  beforeAll(async () => {
    ctx = await createRealtimeTestContext();
  });

  afterAll(async () => {
    for (const socket of sockets) socket.ws.terminate();
    await ctx.built.app.close();
    if (ctx.redis.isOpen) await ctx.redis.quit();
  });

  async function token(
    tenantId: string,
    permissions: string[] = ["incidents:read"],
  ): Promise<string> {
    const signed = await ctx.keys.signer({
      userId: randomUUID(),
      tenantId,
      sessionId: randomUUID(),
      role: permissions.includes("admin:manage") ? "tenant_admin" : "operator",
      permissions,
    });
    return signed.token;
  }

  async function open(options: {
    host: string;
    tenantId: string;
    permissions?: string[];
    origin?: string;
  }): Promise<SocketClient> {
    const socket = await connect(
      {
        host: options.host,
        origin: options.origin ?? `http://${options.host}:3000`,
        token: await token(options.tenantId, options.permissions),
      },
      ctx.port,
    );
    sockets.push(socket);
    return socket;
  }

  async function subscribe(socket: SocketClient, topic: string) {
    socket.send({ type: "subscribe", topic });
    return socket.next();
  }

  async function openAnonymous(host: string): Promise<SocketClient> {
    const socket = await connect(
      { host, origin: `http://${host}:3000` },
      ctx.port,
    );
    sockets.push(socket);
    return socket;
  }

  async function publish(tenantId: string, topic = "operational-feed") {
    await ctx.redis.publish(
      realtimeChannel(tenantId),
      JSON.stringify({
        topic,
        eventId: randomUUID(),
        eventType: "operations.incident.created",
        schemaVersion: 1,
        resourceId: randomUUID(),
        resourceVersion: 1,
        occurredAt: new Date().toISOString(),
      }),
    );
  }

  it("delivers an event only to the matching tenant's sockets", async () => {
    const socketA = await open({ host: ctx.hostA, tenantId: ctx.tenantA });
    expect((await socketA.next()).type).toBe("ready");
    expect(await subscribe(socketA, "operational-feed")).toMatchObject({
      type: "subscribed",
      topic: "operational-feed",
    });

    const socketB = await open({ host: ctx.hostB, tenantId: ctx.tenantB });
    expect((await socketB.next()).type).toBe("ready");
    expect(await subscribe(socketB, "operational-feed")).toMatchObject({
      type: "subscribed",
    });

    await publish(ctx.tenantA);
    expect(await socketA.next()).toMatchObject({
      type: "event",
      topic: "operational-feed",
    });
    expect(await socketB.expectNone(300)).toBe(true);

    await publish(ctx.tenantB);
    expect(await socketB.next()).toMatchObject({ type: "event" });
  });

  it("denies a subscription the token has no permission for", async () => {
    const socket = await open({ host: ctx.hostA, tenantId: ctx.tenantA });
    await socket.next(); // ready
    expect(await subscribe(socket, "admin")).toMatchObject({
      type: "error",
      code: "forbidden",
    });
  });

  it("allows the admin topic with the admin permission", async () => {
    const socket = await open({
      host: ctx.hostA,
      tenantId: ctx.tenantA,
      permissions: ["incidents:read", "admin:manage"],
    });
    await socket.next();
    expect(await subscribe(socket, "admin")).toMatchObject({
      type: "subscribed",
      topic: "admin",
    });
  });

  it("gates the participation topic on participation:read", async () => {
    const denied = await open({ host: ctx.hostA, tenantId: ctx.tenantA });
    await denied.next();
    expect(await subscribe(denied, "participation")).toMatchObject({
      type: "error",
      code: "forbidden",
    });
    denied.close();

    const allowed = await open({
      host: ctx.hostA,
      tenantId: ctx.tenantA,
      permissions: ["participation:read"],
    });
    await allowed.next();
    expect(await subscribe(allowed, "participation")).toMatchObject({
      type: "subscribed",
      topic: "participation",
    });
    await publish(ctx.tenantA, "participation");
    expect(await allowed.next()).toMatchObject({
      type: "event",
      topic: "participation",
    });
    allowed.close();
  });

  it("rejects a token whose tenant does not match the host", async () => {
    await expect(
      open({ host: ctx.hostA, tenantId: ctx.tenantB }),
    ).rejects.toThrow(/403|handshake/);
  });

  it("rejects a foreign origin", async () => {
    await expect(
      open({
        host: ctx.hostA,
        tenantId: ctx.tenantA,
        origin: "http://evil.example:3000",
      }),
    ).rejects.toThrow(/403|handshake/);
  });

  it("rejects a suspended tenant at the handshake", async () => {
    await expect(
      open({ host: "suspended.test", tenantId: ctx.tenantA }),
    ).rejects.toThrow(/403|handshake/);
  });

  it("accepts an anonymous connection for a known host (public-map only)", async () => {
    const socket = await openAnonymous(ctx.hostA);
    expect(await socket.next()).toMatchObject({
      type: "ready",
      tenantId: ctx.tenantA,
      userId: "",
      anonymous: true,
    });
    expect(await subscribe(socket, "public-map")).toMatchObject({
      type: "subscribed",
      topic: "public-map",
    });
    await publish(ctx.tenantA, "public-map");
    expect(await socket.next()).toMatchObject({
      type: "event",
      topic: "public-map",
      eventType: "operations.incident.created",
    });
  });

  it("rejects anonymous subscriptions to authenticated topics", async () => {
    const socket = await openAnonymous(ctx.hostA);
    expect((await socket.next()).type).toBe("ready");
    expect(await subscribe(socket, "operational-feed")).toMatchObject({
      type: "error",
      code: "forbidden",
    });
    expect(await subscribe(socket, "admin")).toMatchObject({
      type: "error",
      code: "forbidden",
    });
    // Nothing was joined: an operational hint must not reach the socket.
    await publish(ctx.tenantA, "operational-feed");
    expect(await socket.expectNone(300)).toBe(true);
  });

  it("never delivers one tenant's public-map hint to another tenant", async () => {
    const socketA = await openAnonymous(ctx.hostA);
    await socketA.next();
    await subscribe(socketA, "public-map");
    const socketB = await openAnonymous(ctx.hostB);
    await socketB.next();
    await subscribe(socketB, "public-map");

    await publish(ctx.tenantA, "public-map");
    expect(await socketA.next()).toMatchObject({
      type: "event",
      topic: "public-map",
    });
    expect(await socketB.expectNone(300)).toBe(true);

    await publish(ctx.tenantB, "public-map");
    expect(await socketB.next()).toMatchObject({ type: "event" });
  });

  it("rejects an anonymous connection for an unknown or suspended host", async () => {
    await expect(
      connect(
        { host: "unknown.test", origin: "http://unknown.test:3000" },
        ctx.port,
      ),
    ).rejects.toThrow(/404|handshake/);
    await expect(
      connect(
        { host: "suspended.test", origin: "http://suspended.test:3000" },
        ctx.port,
      ),
    ).rejects.toThrow(/403|handshake/);
  });

  it("still rejects an invalid access token instead of downgrading", async () => {
    await expect(
      connect(
        {
          host: ctx.hostA,
          origin: `http://${ctx.hostA}:3000`,
          token: "not-a-valid-token",
        },
        ctx.port,
      ),
    ).rejects.toThrow(/401|handshake/);
  });

  it("lets staff subscribe to public-map without a topic permission", async () => {
    const socket = await open({
      host: ctx.hostA,
      tenantId: ctx.tenantA,
      permissions: ["documents:read"],
    });
    expect(await socket.next()).toMatchObject({
      type: "ready",
      anonymous: false,
    });
    expect(await subscribe(socket, "public-map")).toMatchObject({
      type: "subscribed",
      topic: "public-map",
    });
    await publish(ctx.tenantA, "public-map");
    expect(await socket.next()).toMatchObject({
      type: "event",
      topic: "public-map",
    });
  });

  it("counts anonymous connections against their own quota, not staff quota", async () => {
    const quotaCtx = await createRealtimeTestContext({
      maxAnonConnectionsPerTenant: 2,
      // One staff slot: shared counting would reject the second anonymous
      // connection (or the staff one) instead of passing this test.
      maxConnectionsPerTenant: 1,
    });
    const local: SocketClient[] = [];
    try {
      const origin = `http://${quotaCtx.hostA}:3000`;
      local.push(
        await connect({ host: quotaCtx.hostA, origin }, quotaCtx.port),
      );
      local.push(
        await connect({ host: quotaCtx.hostA, origin }, quotaCtx.port),
      );
      for (const socket of local) {
        expect(await socket.next()).toMatchObject({ anonymous: true });
      }
      await expect(
        connect({ host: quotaCtx.hostA, origin }, quotaCtx.port),
      ).rejects.toThrow(/429|handshake/);

      // The exhausted anonymous quota must not block a staff connection.
      const signed = await quotaCtx.keys.signer({
        userId: randomUUID(),
        tenantId: quotaCtx.tenantA,
        sessionId: randomUUID(),
        role: "operator",
        permissions: ["incidents:read"],
      });
      const staff = await connect(
        { host: quotaCtx.hostA, origin, token: signed.token },
        quotaCtx.port,
      );
      local.push(staff);
      expect(await staff.next()).toMatchObject({
        type: "ready",
        tenantId: quotaCtx.tenantA,
        anonymous: false,
      });
    } finally {
      for (const socket of local) socket.ws.terminate();
      await quotaCtx.built.app.close();
      if (quotaCtx.redis.isOpen) await quotaCtx.redis.quit();
    }
  });

  it("rejects malformed frames without dropping the connection", async () => {
    const socket = await open({ host: ctx.hostA, tenantId: ctx.tenantA });
    await socket.next(); // ready
    socket.sendRaw("not json");
    expect(await socket.next()).toMatchObject({
      type: "error",
      code: "invalid_message",
    });
    socket.send({ type: "subscribe", topic: "everything" });
    expect(await socket.next()).toMatchObject({
      type: "error",
      code: "invalid_message",
    });
    expect(socket.ws.readyState).toBe(1);
  });
});
