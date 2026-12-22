import type { RealtimeTopic } from "@civitas/contracts";
import type { WebSocket } from "ws";

export interface SocketMeta {
  tenantId: string;
  userId: string;
  anonymous: boolean;
  permissions: readonly string[];
  topics: Set<RealtimeTopic>;
  isAlive: boolean;
  expiresAt: number;
  rateWindowStart: number;
  rateCount: number;
  rateViolations: number;
}

/** Ephemeral local state: which sockets are in which tenant room. */
export class LocalRooms {
  private readonly rooms = new Map<string, Set<WebSocket>>();
  private readonly sockets = new Map<WebSocket, SocketMeta>();

  add(ws: WebSocket, meta: SocketMeta): void {
    this.sockets.set(ws, meta);
  }

  remove(ws: WebSocket): void {
    const meta = this.sockets.get(ws);
    if (meta) {
      for (const topic of meta.topics) {
        this.rooms.get(`tenant:${meta.tenantId}:${topic}`)?.delete(ws);
      }
    }
    this.sockets.delete(ws);
  }

  join(ws: WebSocket, room: string): void {
    let members = this.rooms.get(room);
    if (!members) {
      members = new Set();
      this.rooms.set(room, members);
    }
    members.add(ws);
  }

  leave(ws: WebSocket, room: string): void {
    this.rooms.get(room)?.delete(ws);
  }

  members(room: string): ReadonlySet<WebSocket> | undefined {
    return this.rooms.get(room);
  }

  meta(ws: WebSocket): SocketMeta | undefined {
    return this.sockets.get(ws);
  }

  get size(): number {
    return this.sockets.size;
  }
}
