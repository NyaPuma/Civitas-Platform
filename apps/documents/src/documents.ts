import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  Document,
  DocumentCategory,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { NotFoundError } from "@civitas/service-kit";
import { buildDocumentEvent } from "./events.ts";

const COLUMNS = `id, title, category, filename, content_type, size_bytes,
                 checksum_sha256, object_key, public, created_at`;

interface DocumentRow {
  id: string;
  title: string;
  category: DocumentCategory;
  filename: string;
  content_type: string;
  size_bytes: string;
  checksum_sha256: string;
  object_key: string;
  public: boolean;
  created_at: Date;
}

function mapDocument(row: DocumentRow): Document {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    filename: row.filename,
    contentType: row.content_type,
    sizeBytes: Number(row.size_bytes),
    checksumSha256: row.checksum_sha256,
    public: row.public,
    createdAt: row.created_at.toISOString(),
  };
}

export interface DocumentContext extends TenantContext {
  correlationId: string;
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listDocuments(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Document>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM documents
                 WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM documents
                WHERE tenant_id = $1
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapDocument,
    }),
  );
}

export async function insertDocument(
  pool: Pool,
  context: DocumentContext,
  input: {
    title: string;
    category: DocumentCategory;
    filename: string;
    contentType: string;
    sizeBytes: number;
    checksumSha256: string;
    objectKey: string;
  },
): Promise<Document> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<DocumentRow>(
      `INSERT INTO documents
         (tenant_id, title, category, filename, content_type, size_bytes,
          checksum_sha256, object_key, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.category,
        input.filename,
        input.contentType,
        input.sizeBytes,
        input.checksumSha256,
        input.objectKey,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Document insert returned no row");
    const document = mapDocument(row);
    const event = buildDocumentEvent({
      eventType: "documents.document.uploaded",
      tenantId: context.tenantId,
      actorId: context.userId,
      document: {
        id: document.id,
        category: document.category,
        sizeBytes: document.sizeBytes,
      },
      correlationId: context.correlationId,
    });
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return document;
  });
}

export async function getDocumentObject(
  pool: Pool,
  context: TenantContext,
  documentId: string,
): Promise<{ id: string; objectKey: string }> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<{ id: string; object_key: string }>(
      "SELECT id, object_key FROM documents WHERE id = $1 AND tenant_id = $2",
      [documentId, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Document not found");
    return { id: row.id, objectKey: row.object_key };
  });
}

export async function deleteDocumentRecord(
  pool: Pool,
  context: DocumentContext,
  documentId: string,
): Promise<{ objectKey: string }> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<{ object_key: string }>(
      `DELETE FROM documents
       WHERE id = $1 AND tenant_id = $2
       RETURNING object_key`,
      [documentId, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Document not found");
    const event = buildDocumentEvent({
      eventType: "documents.document.deleted",
      tenantId: context.tenantId,
      actorId: context.userId,
      document: { id: documentId, category: "unknown" },
      correlationId: context.correlationId,
    });
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return { objectKey: row.object_key };
  });
}

export async function setDocumentPublic(
  pool: Pool,
  context: DocumentContext,
  documentId: string,
  isPublic: boolean,
): Promise<Document> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<DocumentRow>(
      `UPDATE documents SET public = $3
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [documentId, context.tenantId, isPublic],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Document not found");
    const document = mapDocument(row);
    const event = buildDocumentEvent({
      eventType: "documents.document.updated",
      tenantId: context.tenantId,
      actorId: context.userId,
      document: { id: document.id, category: document.category, public: isPublic },
      correlationId: context.correlationId,
    });
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return document;
  });
}

export interface PublicDocumentMeta {
  id: string;
  title: string;
  category: Document["category"];
  filename: string;
  sizeBytes: number;
  objectKey: string;
}

/** Public read path: tenant resolved by host; only public documents. */
export async function listPublicDocuments(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicDocumentMeta>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<
        {
          id: string;
          title: string;
          category: Document["category"];
          filename: string;
          size_bytes: string;
          object_key: string;
        },
        PublicDocumentMeta
      >(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM documents
                   WHERE tenant_id = $1 AND public = true`,
        countParams: [tenantId],
        dataSql: `SELECT id, title, category, filename, size_bytes, object_key
                  FROM documents
                  WHERE tenant_id = $1 AND public = true
                  ORDER BY created_at DESC, id DESC`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          title: row.title,
          category: row.category,
          filename: row.filename,
          sizeBytes: Number(row.size_bytes),
          objectKey: row.object_key,
        }),
      }),
  );
}
