import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  AlertSubscription,
  CreateAlertSubscriptionRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, email, parish, topics, status, consent_at, created_at`;

interface SubscriptionRow {
  id: string;
  email: string;
  parish: string | null;
  topics: unknown;
  status: AlertSubscription["status"];
  consent_at: Date;
  created_at: Date;
  unsubscribe_token?: string;
}

function mapSubscription(row: SubscriptionRow): AlertSubscription {
  return {
    id: row.id,
    email: row.email,
    parish: row.parish,
    topics: Array.isArray(row.topics)
      ? row.topics.filter((t): t is string => typeof t === "string")
      : [],
    status: row.status,
    consentAt: row.consent_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Public subscribe: idempotent per (tenant, email, parish). Re-subscribing
 * refreshes consent and rotates the unsubscribe token; the token is returned
 * once so the confirmation UI can offer the unsubscribe link immediately.
 */
export async function createAlertSubscription(
  pool: Pool,
  tenantId: string,
  input: CreateAlertSubscriptionRequest,
): Promise<{ subscription: AlertSubscription; unsubscribeToken: string }> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<SubscriptionRow>(
        `INSERT INTO alert_subscriptions (tenant_id, email, parish, topics, status)
         VALUES ($1, lower($2), $3, $4::jsonb, 'active')
         ON CONFLICT (tenant_id, email, parish) DO UPDATE
           SET topics = EXCLUDED.topics, status = 'active',
               consent_at = now(), unsubscribe_token = gen_random_uuid(),
               updated_at = now()
         RETURNING ${COLUMNS}, unsubscribe_token`,
        [tenantId, input.email, input.parish ?? null, JSON.stringify(input.topics)],
      );
      const row = result.rows[0];
      if (!row?.unsubscribe_token) throw new Error("Subscription insert returned no row");
      return { subscription: mapSubscription(row), unsubscribeToken: row.unsubscribe_token };
    },
  );
}

/** Unsubscribe by token within the host-resolved tenant; unknown tokens 404. */
export async function unsubscribeAlert(
  pool: Pool,
  tenantId: string,
  token: string,
): Promise<void> {
  await withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query(
        `UPDATE alert_subscriptions
         SET status = 'unsubscribed', updated_at = now()
         WHERE tenant_id = $1 AND unsubscribe_token = $2::uuid AND status = 'active'`,
        [tenantId, token],
      );
      if (result.rowCount === 0) throw new NotFoundError("Subscription not found");
    },
  );
}

export async function listAlertSubscriptions(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<AlertSubscription>> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    (client) =>
      paginatedQuery(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM alert_subscriptions WHERE tenant_id = $1`,
        countParams: [context.tenantId],
        dataSql: `SELECT ${COLUMNS} FROM alert_subscriptions WHERE tenant_id = $1
                  ORDER BY created_at DESC, id DESC`,
        dataParams: [context.tenantId],
        params,
        mapRow: mapSubscription,
      }),
  );
}
