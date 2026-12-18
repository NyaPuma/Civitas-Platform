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

  it("rejects a connection without a token", async () => {
    await expect(connect({ host: ctx.hostA }, ctx.port)).rejects.toThrow(
      /401|handshake/,
    );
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
