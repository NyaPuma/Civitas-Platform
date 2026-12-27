import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  ApproveEditorialArticleRequest,
  ArchiveEditorialArticleRequest,
  CreateEditorialArticleRequest,
  EditorialArticle,
  EditorialArticleRevision,
  EditorialRevisionAction,
  PublicEditorialArticle,
  RequestChangesEditorialArticleRequest,
  SubmitEditorialArticleRequest,
  UpdateEditorialArticleRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, title, body, status, publish_at, version, created_at, updated_at`;

interface EditorialArticleRow {
  id: string;
  title: string;
  body: string;
  status: EditorialArticle["status"];
  publish_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapArticle(row: EditorialArticleRow): EditorialArticle {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    status: row.status,
    publishAt: row.publish_at ? row.publish_at.toISOString() : null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

async function insertRevision(
  client: {
    query: (
      text: string,
      values?: unknown[],
    ) => Promise<{ rows: unknown[] }>;
  },
  context: TenantContext,
  articleId: string,
  version: number,
  action: EditorialRevisionAction,
  changedFields: string[],
  note?: string,
): Promise<void> {
  await client.query(
    `INSERT INTO editorial_article_revisions
       (tenant_id, article_id, version, action, actor_id, note, changed_fields)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      context.tenantId,
      articleId,
      version,
      action,
      context.userId,
      note ?? null,
      changedFields,
    ],
  );
}

export async function listEditorialArticles(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<EditorialArticle>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM editorial_articles
                 WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM editorial_articles
                WHERE tenant_id = $1
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapArticle,
    }),
  );
}

export async function getEditorialArticle(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<EditorialArticle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<EditorialArticleRow>(
      `SELECT ${COLUMNS} FROM editorial_articles
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Editorial article not found");
    return mapArticle(row);
  });
}

export async function createEditorialArticle(
  pool: Pool,
  context: TenantContext,
  input: CreateEditorialArticleRequest,
): Promise<EditorialArticle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<EditorialArticleRow>(
      `INSERT INTO editorial_articles
         (tenant_id, title, body, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING ${COLUMNS}`,
      [context.tenantId, input.title, input.body, context.userId],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Editorial article insert returned no row");
    await insertRevision(
      client,
      context,
      row.id,
      row.version,
      "created",
      ["title", "body"],
    );
    return mapArticle(row);
  });
}

export async function updateEditorialArticle(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateEditorialArticleRequest,
): Promise<EditorialArticle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: EditorialArticle["status"];
    }>(
      `SELECT version, status FROM editorial_articles
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Editorial article not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Article was modified by another request");
    }
    if (current.status !== "draft") {
      throw new ConflictError("Only draft articles can be edited");
    }

    const changedFields: string[] = [];
    const sets: string[] = [];
    const values: unknown[] = [id, context.tenantId];
    if (input.title !== undefined) {
      sets.push(`title = $${values.length + 1}`);
      values.push(input.title);
      changedFields.push("title");
    }
    if (input.body !== undefined) {
      sets.push(`body = $${values.length + 1}`);
      values.push(input.body);
      changedFields.push("body");
    }
    if (sets.length === 0) {
      throw new ConflictError("No changes provided");
    }
    sets.push(`version = version + 1`);
    sets.push(`updated_at = now()`);

    const result = await client.query<EditorialArticleRow>(
      `UPDATE editorial_articles
       SET ${sets.join(", ")}
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      values,
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Article was modified by another request");
    await insertRevision(
      client,
      context,
      row.id,
      row.version,
      "updated",
      changedFields,
    );
    return mapArticle(row);
  });
}

export async function submitEditorialArticle(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: SubmitEditorialArticleRequest,
): Promise<EditorialArticle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: EditorialArticle["status"];
    }>(
      `SELECT version, status FROM editorial_articles
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Editorial article not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Article was modified by another request");
    }
    if (current.status !== "draft") {
      throw new ConflictError("Only draft articles can be submitted");
    }

    const result = await client.query<EditorialArticleRow>(
      `UPDATE editorial_articles
       SET status = 'in_review', version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Article was modified by another request");
    await insertRevision(
      client,
      context,
      row.id,
      row.version,
      "submitted",
      ["status"],
    );
    return mapArticle(row);
  });
}

export async function approveEditorialArticle(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: ApproveEditorialArticleRequest,
): Promise<EditorialArticle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: EditorialArticle["status"];
    }>(
      `SELECT version, status FROM editorial_articles
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Editorial article not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Article was modified by another request");
    }
    if (current.status !== "in_review") {
      throw new ConflictError("Only in-review articles can be approved");
    }

    const result = await client.query<EditorialArticleRow>(
      `UPDATE editorial_articles
       SET status = 'approved', publish_at = $3, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId, input.publishAt],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Article was modified by another request");
    await insertRevision(
      client,
      context,
      row.id,
      row.version,
      "approved",
      ["status", "publish_at"],
    );
    return mapArticle(row);
  });
}

export async function requestChangesEditorialArticle(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: RequestChangesEditorialArticleRequest,
): Promise<EditorialArticle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: EditorialArticle["status"];
    }>(
      `SELECT version, status FROM editorial_articles
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Editorial article not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Article was modified by another request");
    }
    if (current.status !== "in_review") {
      throw new ConflictError("Only in-review articles can have changes requested");
    }

    const result = await client.query<EditorialArticleRow>(
      `UPDATE editorial_articles
       SET status = 'draft', version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Article was modified by another request");
    await insertRevision(
      client,
      context,
      row.id,
      row.version,
      "requested_changes",
      ["status"],
      input.note,
    );
    return mapArticle(row);
  });
}

export async function archiveEditorialArticle(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: ArchiveEditorialArticleRequest,
): Promise<EditorialArticle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: EditorialArticle["status"];
    }>(
      `SELECT version, status FROM editorial_articles
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Editorial article not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Article was modified by another request");
    }
    if (current.status !== "approved") {
      throw new ConflictError("Only approved articles can be archived");
    }

    const result = await client.query<EditorialArticleRow>(
      `UPDATE editorial_articles
       SET status = 'archived', version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Article was modified by another request");
    await insertRevision(
      client,
      context,
      row.id,
      row.version,
      "archived",
      ["status"],
    );
    return mapArticle(row);
  });
}

export async function listEditorialArticleRevisions(
  pool: Pool,
  context: TenantContext,
  articleId: string,
): Promise<EditorialArticleRevision[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    // Verify the article exists in this tenant first
    const article = await client.query<{ id: string }>(
      `SELECT id FROM editorial_articles WHERE id = $1 AND tenant_id = $2`,
      [articleId, context.tenantId],
    );
    if (article.rows.length === 0) {
      throw new NotFoundError("Editorial article not found");
    }

    const result = await client.query<{
      id: string;
      article_id: string;
      version: number;
      action: EditorialRevisionAction;
      actor_id: string;
      note: string | null;
      changed_fields: string[];
      created_at: Date;
    }>(
      `SELECT id, article_id, version, action, actor_id, note, changed_fields, created_at
       FROM editorial_article_revisions
       WHERE article_id = $1 AND tenant_id = $2
       ORDER BY version ASC`,
      [articleId, context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      articleId: row.article_id,
      version: row.version,
      action: row.action,
      actorId: row.actor_id,
      note: row.note,
      changedFields: row.changed_fields,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

/**
 * Public read path: no credential. The tenant is resolved from the host by
 * the caller; only approved articles whose publishAt is due are returned.
 */
export async function listPublicEditorialArticles(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicEditorialArticle>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<
        {
          id: string;
          title: string;
          body: string;
          publish_at: Date;
        },
        PublicEditorialArticle
      >(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM editorial_articles
                   WHERE tenant_id = $1
                     AND status = 'approved'
                     AND publish_at IS NOT NULL
                     AND publish_at <= now()`,
        countParams: [tenantId],
        dataSql: `SELECT id, title, body, publish_at
                  FROM editorial_articles
                  WHERE tenant_id = $1
                    AND status = 'approved'
                    AND publish_at IS NOT NULL
                    AND publish_at <= now()
                  ORDER BY publish_at DESC, id`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          title: row.title,
          body: row.body,
          publishAt: row.publish_at.toISOString(),
        }),
      }),
  );
}

export async function getPublicEditorialArticle(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<PublicEditorialArticle> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<{
        id: string;
        title: string;
        body: string;
        publish_at: Date;
      }>(
        `SELECT id, title, body, publish_at
         FROM editorial_articles
         WHERE id = $1
           AND tenant_id = $2
           AND status = 'approved'
           AND publish_at IS NOT NULL
           AND publish_at <= now()`,
        [id, tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Article not found");
      return {
        id: row.id,
        title: row.title,
        body: row.body,
        publishAt: row.publish_at.toISOString(),
      };
    },
  );
}
