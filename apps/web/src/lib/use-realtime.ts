"use client";

import { useEffect, useRef, useState } from "react";

export type RealtimeStatus = "connecting" | "live" | "offline";

/** Bounded exponential backoff shared by reconnect and session-refresh retries. */
export function realtimeRetryDelay(attempt: number): number {
  return Math.min(30_000, 500 * 2 ** Math.max(0, attempt));
}

export const MAX_SESSION_REFRESH_ATTEMPTS = 3;

/**
 * Tenant-scoped realtime subscription. The server derives the tenant from the
 * host and the signed cookie; this hook only names an allowed topic.
 *
 * Anonymous mode (`public-map` for signed-out visitors): the gateway accepts
 * a cookie-less host-scoped connection, so a dropped socket is simply
 * reconnected with backoff - there is no session to refresh, and calling the
 * refresh endpoint would only fail.
 */
export function useRealtime(options: {
  port: string | null;
  topic: string;
  onEvent: () => void;
  anonymous?: boolean;
}): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const attempts = useRef(0);
  const refreshAttempts = useRef(0);
  const onEventRef = useRef(options.onEvent);
  onEventRef.current = options.onEvent;

  useEffect(() => {
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const url = options.port
        ? `${protocol}://${window.location.hostname}:${options.port}/realtime`
        : `${protocol}://${window.location.host}/realtime`;
      socket = new WebSocket(url);
      setStatus("connecting");

      socket.onopen = () => {
        attempts.current = 0;
        refreshAttempts.current = 0;
        setStatus("live");
        socket?.send(JSON.stringify({ type: "subscribe", topic: options.topic }));
        // Reconcile anything missed while disconnected.
        onEventRef.current();
      };
      socket.onmessage = (raw) => {
        try {
          const message = JSON.parse(String(raw.data)) as { type?: string };
          if (message.type === "event") onEventRef.current();
          if (message.type === "session-expired") socket?.close();
        } catch {
          // Ignore malformed frames; the server is authoritative.
        }
      };
      socket.onclose = (event) => {
        setStatus("offline");
        socket = null;
        if (disposed) return;
        if (event.code === 4401 && !options.anonymous) {
          // Bounded refresh cycle: retry with backoff, then stay offline
          // instead of dying silently after a single failed refresh. A
          // failed refresh reconnects, which re-enters this path (bounded
          // by refreshAttempts) if the session is still rejected.
          if (refreshAttempts.current >= MAX_SESSION_REFRESH_ATTEMPTS) return;
          const delay = realtimeRetryDelay(refreshAttempts.current);
          refreshAttempts.current += 1;
          retryTimer = setTimeout(() => {
            if (disposed) return;
            void fetch("/api/auth/refresh", { method: "POST" }).finally(() => {
              if (!disposed) connect();
            });
          }, delay);
          return;
        }
        const delay = realtimeRetryDelay(attempts.current);
        attempts.current += 1;
        retryTimer = setTimeout(connect, delay);
      };
      socket.onerror = () => socket?.close();
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      socket?.close();
    };
  }, [options.port, options.topic, options.anonymous]);

  return status;
}
