import { createHash } from "node:crypto";
import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateNoticeRequest,
  Notice,
  NoticeCertificate,
  PublicNotice,
  UpdateNoticeRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, title, body, severity, visibility, status, starts_at,
                  ends_at, published_at, affected_area, guidance, archived_at,
                  archive_hash, version, created_at, updated_at`;

interface NoticeRow {
  id: string;
  title: string;
  body: string;
  severity: Notice["severity"];
  visibility: Notice["visibility"];
  status: Notice["status"];
  starts_at: Date;
  ends_at: Date | null;
  published_at: Date | null;
  affected_area: string | null;
  guidance: string | null;
  archived_at: Date | null;
  archive_hash: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapNotice(row: NoticeRow): Notice {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    severity: row.severity,
    visibility: row.visibility,
    status: row.status,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at ? row.ends_at.toISOString() : null,
    publishedAt: row.published_at ? row.published_at.toISOString() : null,
    affectedArea: row.affected_area,
    guidance: row.guidance,
    archivedAt: row.archived_at ? row.archived_at.toISOString() : null,
    archiveHash: row.archive_hash,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listNotices(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Notice>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM notices
                 WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM notices
                WHERE tenant_id = $1
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapNotice,
    }),
  );
}

export async function createNotice(
  pool: Pool,
  context: TenantContext,
  input: CreateNoticeRequest,
): Promise<Notice> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<NoticeRow>(
      `INSERT INTO notices
         (tenant_id, title, body, severity, visibility, starts_at, ends_at,
          affected_area, guidance, created_by)
       VALUES ($1, $2, $3, $4, $5, coalesce($6::timestamptz, now()), $7::timestamptz,
               $8, $9, $10)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.body,
        input.severity,
        input.visibility,
        input.startsAt ?? null,
        input.endsAt ?? null,
        input.affectedArea ?? null,
        input.guidance ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Notice insert returned no row");
    return mapNotice(row);
  });
}

export async function updateNotice(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateNoticeRequest,
): Promise<Notice> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<NoticeRow>(
      `SELECT ${COLUMNS} FROM notices
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Notice not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Notice was modified by another request");
    }
    // Archived edicts are frozen: no status change leaves the archive.
    if (current.status === "archived" && input.status && input.status !== "archived") {
      throw new ConflictError("Archived notice is immutable");
    }
    const status = input.status ?? current.status;
    const publishedAt =
      status === "published"
        ? (current.published_at ?? new Date())
        : current.published_at;
    const archiving = status === "archived" && current.status !== "archived";
    const archivedAt = archiving
      ? new Date()
      : current.archived_at;
    const archiveHash = archiving
      ? createHash("sha256")
          .update(
            JSON.stringify([
              current.id,
              current.title,
              current.body,
              current.severity,
              current.affected_area,
              current.guidance,
              publishedAt?.toISOString() ?? null,
              archivedAt?.toISOString() ?? null,
            ]),
          )
          .digest("hex")
      : current.archive_hash;
    const result = await client.query<NoticeRow>(
      `UPDATE notices
       SET status = $3, published_at = $4, archived_at = $5, archive_hash = $6,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId, status, publishedAt, archivedAt, archiveHash],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Notice was modified by another request");
    return mapNotice(row);
  });
}

/**
 * Public read path: no credential. The tenant is resolved from the host by
 * the caller; only published, public, currently active notices are returned.
 */
export async function listPublicNotices(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicNotice>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<
        {
          id: string;
          title: string;
          body: string;
          severity: PublicNotice["severity"];
          starts_at: Date;
          ends_at: Date | null;
          published_at: Date | null;
          affected_area: string | null;
          guidance: string | null;
        },
        PublicNotice
      >(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM notices
                   WHERE tenant_id = $1
                     AND status = 'published'
                     AND visibility = 'public'
                     AND starts_at <= now()
                     AND (ends_at IS NULL OR ends_at > now())`,
        countParams: [tenantId],
        dataSql: `SELECT id, title, body, severity, starts_at, ends_at, published_at,
                         affected_area, guidance
                  FROM notices
                  WHERE tenant_id = $1
                    AND status = 'published'
                    AND visibility = 'public'
                    AND starts_at <= now()
                    AND (ends_at IS NULL OR ends_at > now())
                  ORDER BY published_at DESC NULLS LAST, id`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          title: row.title,
          body: row.body,
          severity: row.severity,
          startsAt: row.starts_at.toISOString(),
          endsAt: row.ends_at ? row.ends_at.toISOString() : null,
          publishedAt: row.published_at ? row.published_at.toISOString() : null,
          affectedArea: row.affected_area,
          guidance: row.guidance,
        }),
      }),
  );
}

/** Public archive: frozen edicts only, newest withdrawal first. */
export async function listPublicNoticeArchive(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<NoticeCertificate>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<NoticeRow, NoticeCertificate>(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM notices
                   WHERE tenant_id = $1 AND status = 'archived'
                     AND visibility = 'public' AND archive_hash IS NOT NULL`,
        countParams: [tenantId],
        dataSql: `SELECT ${COLUMNS} FROM notices
                  WHERE tenant_id = $1 AND status = 'archived'
                    AND visibility = 'public' AND archive_hash IS NOT NULL
                  ORDER BY archived_at DESC NULLS LAST, id`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          title: row.title,
          body: row.body,
          severity: row.severity,
          startsAt: row.starts_at.toISOString(),
          endsAt: row.ends_at ? row.ends_at.toISOString() : null,
          publishedAt: row.published_at ? row.published_at.toISOString() : null,
          affectedArea: row.affected_area,
          guidance: row.guidance,
          archivedAt: row.archived_at ? row.archived_at.toISOString() : nowIso(row),
          archiveHash: row.archive_hash ?? "",
        }),
      }),
  );
}

function nowIso(row: NoticeRow): string {
  return (row.archived_at ?? row.updated_at).toISOString();
}

/** Certificate data for one archived edict; drafts/active notices 404. */
export async function getPublicNoticeCertificate(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<NoticeCertificate> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<NoticeRow>(
        `SELECT ${COLUMNS} FROM notices
         WHERE id = $1 AND tenant_id = $2 AND status = 'archived'
           AND visibility = 'public' AND archive_hash IS NOT NULL`,
        [id, tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Notice certificate not found");
      return {
        id: row.id,
        title: row.title,
        body: row.body,
        severity: row.severity,
        startsAt: row.starts_at.toISOString(),
        endsAt: row.ends_at ? row.ends_at.toISOString() : null,
        publishedAt: row.published_at ? row.published_at.toISOString() : null,
        affectedArea: row.affected_area,
        guidance: row.guidance,
        archivedAt: nowIso(row),
        archiveHash: row.archive_hash ?? "",
      };
    },
  );
}
