"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useRealtime } from "@/lib/use-realtime";

/** Wallboard refresher: any operational-feed event reloads the server data. */
export function CrisisRefresher({ realtimePort }: { realtimePort: string | null }) {
  const router = useRouter();
  const status = useRealtime({
    port: realtimePort,
    topic: "operational-feed",
    onEvent: () => router.refresh(),
  });
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(timer);
  }, [router]);
  return <span className="muted" data-realtime={status} aria-hidden="true" />;
}
