import { SYSTEM_ACTOR_ID, withTenantTransaction, type Pool } from "@civitas/db";
import type { WorkerLogger } from "./outbox-relay.ts";

export interface ParticipationRetentionSweepOptions {
  pool: Pool;
  retentionDays: number;
  logger: WorkerLogger;
}

/**
 * Deletes ballot receipts older than the retention window. Cross-tenant
 * enumeration goes through the SECURITY DEFINER function (tenant ids only);
 * each deletion runs inside that tenant's own transaction as civitas_app, so
 * RLS scopes it. Ballots and the voter registry are never touched.
 */
export async function runParticipationRetentionSweep(
  options: ParticipationRetentionSweepOptions,
): Promise<{ tenants: number; deleted: number }> {
  const tenants = await options.pool.query<{ tenant_id: string }>(
    "SELECT participation_retention_tenant_ids($1) AS tenant_id",
    [options.retentionDays],
  );
  let deleted = 0;
  for (const row of tenants.rows) {
    const count = await withTenantTransaction(
      options.pool,
      { tenantId: row.tenant_id, actorId: SYSTEM_ACTOR_ID },
      async (client) => {
        const result = await client.query(
          "DELETE FROM ballot_receipts WHERE created_at < now() - $1 * interval '1 day'",
          [options.retentionDays],
        );
        return result.rowCount ?? 0;
      },
    );
    deleted += count;
  }
  if (tenants.rows.length > 0) {
    options.logger.info(
      {
        tenants: tenants.rows.length,
        deleted,
        retentionDays: options.retentionDays,
      },
      "participation receipt retention sweep completed",
    );
  }
  return { tenants: tenants.rows.length, deleted };
}

export interface ParticipationRetentionLoopHandle {
  stop: () => Promise<void>;
}

/** Periodic sweep; a failed run is logged and retried on the next tick. */
export function startParticipationRetentionLoop(
  options: ParticipationRetentionSweepOptions & { intervalMs: number },
): ParticipationRetentionLoopHandle {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<void> | null = null;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    running = (async () => {
      try {
        await runParticipationRetentionSweep(options);
      } catch (error) {
        options.logger.error(
          { err: error },
          "participation receipt retention sweep failed",
        );
      }
    })();
    await running;
    running = null;
    if (!stopped) timer = setTimeout(() => void tick(), options.intervalMs);
  };
  timer = setTimeout(() => void tick(), 0);

  return {
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
    },
  };
}
