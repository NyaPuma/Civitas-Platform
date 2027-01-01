import type { Pool } from "@civitas/db";
import {
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateStockItemRequest,
  CreateStockMovementRequest,
  StockItem,
  StockMovement,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

const ITEM_COLUMNS = `id, sku, name, unit, quantity, reorder_threshold, unit_cost_cents, expires_on, location_label, version, created_at, updated_at`;

interface ItemRow {
  id: string;
  sku: string | null;
  name: string;
  unit: string;
  quantity: number;
  reorder_threshold: number;
  unit_cost_cents: string;
  expires_on: string | null;
  location_label: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapItem(row: ItemRow): StockItem {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    unit: row.unit,
    quantity: row.quantity,
    reorderThreshold: row.reorder_threshold,
    unitCostCents: Number(row.unit_cost_cents),
    belowReorder: row.quantity <= row.reorder_threshold,
    expiresOn: row.expires_on,
    locationLabel: row.location_label,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createStockItem(
  pool: Pool,
  context: TenantContext,
  input: CreateStockItemRequest,
): Promise<StockItem> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ItemRow>(
      `INSERT INTO stock_items
         (tenant_id, sku, name, unit, quantity, reorder_threshold, unit_cost_cents, expires_on, location_label, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${ITEM_COLUMNS}`,
      [
        context.tenantId,
        input.sku ?? null,
        input.name,
        input.unit,
        input.quantity,
        input.reorderThreshold,
        input.unitCostCents,
        input.expiresOn ?? null,
        input.locationLabel ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Stock item insert returned no row");
    return mapItem(row);
  });
}

export async function listStockItems(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<StockItem>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM stock_items WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${ITEM_COLUMNS} FROM stock_items
                WHERE tenant_id = $1 ORDER BY name, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapItem,
    }),
  );
}

const MOVEMENT_COLUMNS = `id, item_id, kind, delta, work_order_id, reason, created_by, created_at`;

interface MovementRow {
  id: string;
  item_id: string;
  kind: StockMovement["kind"];
  delta: number;
  work_order_id: string | null;
  reason: string | null;
  created_by: string;
  created_at: Date;
}

function mapMovement(row: MovementRow): StockMovement {
  return {
    id: row.id,
    itemId: row.item_id,
    kind: row.kind,
    delta: row.delta,
    workOrderId: row.work_order_id,
    reason: row.reason,
    actorUserId: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Apply a movement atomically: lock the item, reject stock going negative,
 * then record the movement and the new quantity together.
 */
export async function createStockMovement(
  pool: Pool,
  context: TenantContext,
  input: CreateStockMovementRequest,
): Promise<StockMovement> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const locked = await client.query<{ quantity: number }>(
      `SELECT quantity FROM stock_items
       WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [input.itemId, context.tenantId],
    );
    const item = locked.rows[0];
    if (!item) throw new NotFoundError("Stock item not found");
    const next = item.quantity + input.delta;
    if (next < 0) {
      throw new ConflictError("Movement would make stock negative");
    }
    await client.query(
      `UPDATE stock_items SET quantity = $3, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [input.itemId, context.tenantId, next],
    );
    if (input.workOrderId) {
      const workOrder = await client.query(
        `SELECT id FROM work_orders WHERE tenant_id = $1 AND id = $2`,
        [context.tenantId, input.workOrderId],
      );
      if (!workOrder.rows[0]) throw new NotFoundError("Work order not found");
    }
    const result = await client.query<MovementRow>(
      `INSERT INTO stock_movements (tenant_id, item_id, kind, delta, work_order_id, reason, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${MOVEMENT_COLUMNS}`,
      [
        context.tenantId,
        input.itemId,
        input.kind,
        input.delta,
        input.workOrderId ?? null,
        input.reason ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Stock movement insert returned no row");
    return mapMovement(row);
  });
}

export async function listStockMovements(
  pool: Pool,
  context: TenantContext,
  itemId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<StockMovement>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM stock_movements
                 WHERE tenant_id = $1 AND item_id = $2`,
      countParams: [context.tenantId, itemId],
      dataSql: `SELECT ${MOVEMENT_COLUMNS} FROM stock_movements
                WHERE tenant_id = $1 AND item_id = $2
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId, itemId],
      params,
      mapRow: mapMovement,
    }),
  );
}
