import type { RealtimeTopic } from "@civitas/contracts";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isTenantId(value: string): boolean {
  return UUID.test(value);
}

/** Room names are always derived on the server, never accepted from clients. */
export function tenantRoom(tenantId: string, topic: RealtimeTopic): string {
  if (!isTenantId(tenantId)) throw new Error("Invalid tenant id for room");
  return `tenant:${tenantId.toLowerCase()}:${topic}`;
}

/** Ephemeral fan-out channel. Redis is a private, trusted internal channel. */
export function realtimeChannel(tenantId: string): string {
  if (!isTenantId(tenantId)) throw new Error("Invalid tenant id for channel");
  return `civitas:rt:${tenantId.toLowerCase()}`;
}

export function parseRealtimeChannel(channel: string): string | null {
  const prefix = "civitas:rt:";
  if (!channel.startsWith(prefix)) return null;
  const tenantId = channel.slice(prefix.length);
  return isTenantId(tenantId) ? tenantId.toLowerCase() : null;
}
