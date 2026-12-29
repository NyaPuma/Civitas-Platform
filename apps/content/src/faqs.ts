import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateFaqRequest,
  Faq,
  PublicFaq,
  UpdateFaqRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, question, answer, category, sort_order, published,
                  version, created_at, updated_at`;

interface FaqRow {
  id: string;
  question: string;
  answer: string;
  category: string;
  sort_order: number;
  published: boolean;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapFaq(row: FaqRow): Faq {
  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    category: row.category,
    sortOrder: row.sort_order,
    published: row.published,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listFaqs(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Faq>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM faqs WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM faqs WHERE tenant_id = $1
                ORDER BY category, sort_order, question, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapFaq,
    }),
  );
}

export async function createFaq(
  pool: Pool,
  context: TenantContext,
  input: CreateFaqRequest,
): Promise<Faq> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<FaqRow>(
      `INSERT INTO faqs (tenant_id, question, answer, category, sort_order, published, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.question,
        input.answer,
        input.category,
        input.sortOrder,
        input.published,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("FAQ insert returned no row");
    return mapFaq(row);
  });
}

export async function updateFaq(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateFaqRequest,
): Promise<Faq> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<FaqRow>(
      `SELECT ${COLUMNS} FROM faqs WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("FAQ not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("FAQ was modified by another request");
    }
    const result = await client.query<FaqRow>(
      `UPDATE faqs
       SET question = $3, answer = $4, category = $5, sort_order = $6, published = $7,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [
        id,
        context.tenantId,
        input.question ?? current.question,
        input.answer ?? current.answer,
        input.category ?? current.category,
        input.sortOrder ?? current.sort_order,
        input.published ?? current.published,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("FAQ was modified by another request");
    return mapFaq(row);
  });
}

/** Public: published entries only, grouped by staff ordering. */
export async function listPublicFaqs(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicFaq>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<FaqRow, PublicFaq>(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM faqs
                   WHERE tenant_id = $1 AND published = true`,
        countParams: [tenantId],
        dataSql: `SELECT ${COLUMNS} FROM faqs
                  WHERE tenant_id = $1 AND published = true
                  ORDER BY category, sort_order, question, id`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          question: row.question,
          answer: row.answer,
          category: row.category,
        }),
      }),
  );
}
