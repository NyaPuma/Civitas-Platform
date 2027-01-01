import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateDocumentFolderRequest,
  Document,
  DocumentCategory,
  UpdateDocumentGedRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";
import { buildDocumentEvent } from "./events.ts";

const COLUMNS = `id, title, category, filename, content_type, size_bytes,
                 checksum_sha256, object_key, public, folder_id, retention_until,
                 legal_hold, version, supersedes_document_id, created_at`;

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
  folder_id: string | null;
  retention_until: Date | null;
  legal_hold: boolean;
  version: number;
  supersedes_document_id: string | null;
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
    folderId: row.folder_id,
    retentionUntil: row.retention_until
      ? row.retention_until.toISOString().slice(0, 10)
      : null,
    legalHold: row.legal_hold,
    version: row.version,
    supersedesDocumentId: row.supersedes_document_id,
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
  folderId?: string | null,
): Promise<PaginatedResult<Document>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM documents
                 WHERE tenant_id = $1 AND ($2::uuid IS NULL OR folder_id = $2)`,
      countParams: [context.tenantId, folderId ?? null],
      dataSql: `SELECT ${COLUMNS} FROM documents
                WHERE tenant_id = $1 AND ($2::uuid IS NULL OR folder_id = $2)
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId, folderId ?? null],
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
    const held = await client.query<{ legal_hold: boolean }>(
      `SELECT legal_hold FROM documents WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [documentId, context.tenantId],
    );
    if (held.rows[0]?.legal_hold) {
      throw new ConflictError("Document is under legal hold and cannot be deleted");
    }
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

// ─── GED: folders, retention, legal hold, versions ───────────────────────────

export interface DocumentFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export async function createDocumentFolder(
  pool: Pool,
  context: TenantContext,
  input: CreateDocumentFolderRequest,
): Promise<DocumentFolder> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    if (input.parentId) {
      const parent = await client.query(
        `SELECT id FROM document_folders WHERE tenant_id = $1 AND id = $2`,
        [context.tenantId, input.parentId],
      );
      if (!parent.rows[0]) throw new NotFoundError("Parent folder not found");
    }
    const result = await client.query<{
      id: string;
      name: string;
      parent_id: string | null;
      created_at: Date;
    }>(
      `INSERT INTO document_folders (tenant_id, name, parent_id, created_by)
       VALUES ($1,$2,$3,$4)
       RETURNING id, name, parent_id, created_at`,
      [context.tenantId, input.name, input.parentId ?? null, context.userId],
    );
    const row = result.rows[0]!;
    return {
      id: row.id,
      name: row.name,
      parentId: row.parent_id,
      createdAt: row.created_at.toISOString(),
    };
  });
}

export async function listDocumentFolders(
  pool: Pool,
  context: TenantContext,
): Promise<DocumentFolder[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      parent_id: string | null;
      created_at: Date;
    }>(
      `SELECT id, name, parent_id, created_at FROM document_folders
        WHERE tenant_id = $1 ORDER BY name, id`,
      [context.tenantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      parentId: row.parent_id,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function updateDocumentGed(
  pool: Pool,
  context: TenantContext,
  documentId: string,
  input: UpdateDocumentGedRequest,
): Promise<Document> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const found = await client.query<DocumentRow>(
      `SELECT ${COLUMNS} FROM documents
        WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [documentId, context.tenantId],
    );
    const current = found.rows[0];
    if (!current) throw new NotFoundError("Document not found");
    if (
      current.legal_hold &&
      input.retentionUntil !== undefined &&
      input.legalHold !== false
    ) {
      throw new ConflictError(
        "Retention cannot change while the document is under legal hold",
      );
    }
    if (input.folderId) {
      const folder = await client.query(
        `SELECT id FROM document_folders WHERE tenant_id = $1 AND id = $2`,
        [context.tenantId, input.folderId],
      );
      if (!folder.rows[0]) throw new NotFoundError("Folder not found");
    }
    const result = await client.query<DocumentRow>(
      `UPDATE documents
          SET folder_id = CASE WHEN $1::boolean THEN $2::uuid ELSE folder_id END,
              retention_until = CASE WHEN $3::boolean THEN $4::date ELSE retention_until END,
              legal_hold = COALESCE($5, legal_hold)
        WHERE id = $6 AND tenant_id = $7
        RETURNING ${COLUMNS}`,
      [
        input.folderId !== undefined,
        input.folderId ?? null,
        input.retentionUntil !== undefined,
        input.retentionUntil ?? null,
        input.legalHold ?? null,
        documentId,
        context.tenantId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Document not found");
    return mapDocument(row);
  });
}

export async function linkDocumentVersion(
  pool: Pool,
  context: TenantContext,
  newDocumentId: string,
  previousDocumentId: string,
): Promise<Document> {
  if (newDocumentId === previousDocumentId) {
    throw new ConflictError("A document cannot supersede itself");
  }
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const previous = await client.query<DocumentRow>(
      `SELECT ${COLUMNS} FROM documents
        WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [context.tenantId, previousDocumentId],
    );
    const previousRow = previous.rows[0];
    if (!previousRow) throw new NotFoundError("Previous document not found");
    const result = await client.query<DocumentRow>(
      `UPDATE documents
          SET supersedes_document_id = $3, version = $4
        WHERE tenant_id = $1 AND id = $2
        RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        newDocumentId,
        previousDocumentId,
        previousRow.version + 1,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Document not found");
    return mapDocument(row);
  });
}
