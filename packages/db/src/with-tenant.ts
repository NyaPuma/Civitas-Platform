import type { Pool, PoolClient } from "pg";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Actor id for operations performed by a service or an anonymous public read.
 * Authorization never depends on it; RLS policies key on app.tenant_id.
 */
export const SYSTEM_ACTOR_ID = "00000000-0000-4000-8000-000000000000";

export interface TenantTransactionContext {
  tenantId: string;
  actorId: string;
}

/**
 * Runs `fn` inside a transaction whose tenant context is set with SET LOCAL.
 * Pooled connections never retain the context after commit/rollback. Missing
 * or malformed context is rejected before any tenant-owned SQL runs.
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  context: TenantTransactionContext,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!UUID.test(context.tenantId) || !UUID.test(context.actorId)) {
    throw new Error("Invalid tenant transaction context");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.actor_id', $2, true)",
      [context.tenantId, context.actorId],
    );
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
