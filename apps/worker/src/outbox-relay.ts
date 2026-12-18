import type { Pool } from "@civitas/db";
import type { EventEnvelope } from "@civitas/contracts";
import { eventEnvelopeSchema } from "@civitas/contracts";

export interface WorkerLogger {
  info: (obj: object, message?: string) => void;
  warn: (obj: object, message?: string) => void;
  error: (obj: object, message?: string) => void;
}

export interface OutboxRelayDeps {
  relayPool: Pool;
  publish: (event: EventEnvelope) => Promise<void>;
  logger: WorkerLogger;
  batchSize?: number;
}

/**
 * Claims unpublished outbox rows (SKIP LOCKED) and publishes them. Each row is
 * marked published only after the broker acknowledged it. A crash after
 * publish and before commit can republish; JetStream message deduplication
 * (msg id = event id) and consumer inbox keys absorb that.
 */
export async function runOutboxBatch(
  deps: OutboxRelayDeps,
): Promise<number> {
  const batchSize = deps.batchSize ?? 20;
  const client = await deps.relayPool.connect();
  let published = 0;
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string; payload: unknown }>(
      `SELECT id, payload FROM outbox
       WHERE published_at IS NULL
       ORDER BY occurred_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize],
    );
    for (const row of result.rows) {
      try {
        const event = eventEnvelopeSchema.parse(row.payload);
        await deps.publish(event);
        await client.query(
          "UPDATE outbox SET published_at = now(), attempts = attempts + 1 WHERE id = $1",
          [row.id],
        );
        published += 1;
      } catch (error) {
        await client.query(
          "UPDATE outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1",
          [row.id, String(error).slice(0, 500)],
        );
        deps.logger.warn(
          { err: error, outboxId: row.id },
          "outbox publish failed; row retained",
        );
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return published;
}

export interface OutboxRelayHandle {
  runOnce: () => Promise<number>;
  stop: () => Promise<void>;
}

export function startOutboxRelay(
  deps: OutboxRelayDeps & { intervalMs: number },
): OutboxRelayHandle {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    try {
      const count = await runOutboxBatch(deps);
      if (count > 0) deps.logger.info({ published: count }, "outbox batch published");
    } catch (error) {
      deps.logger.error({ err: error }, "outbox relay failed");
    }
    if (!stopped) timer = setTimeout(() => void tick(), deps.intervalMs);
  };
  timer = setTimeout(() => void tick(), 0);

  return {
    runOnce: () => runOutboxBatch(deps),
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
