import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import { Upload } from "@aws-sdk/lib-storage";
import type { Pool } from "@civitas/db";
import {
  BadRequestError,
  PayloadTooLargeError,
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  DOCUMENT_CATEGORIES,
  createDocumentFolderRequestSchema,
  documentUploadMetadataSchema,
  isAllowedDocumentContentType,
  linkDocumentVersionRequestSchema,
  listParamsSchema,
  updateDocumentGedRequestSchema,
  updateDocumentRequestSchema,
} from "@civitas/contracts";
import {
  createDocumentFolder,
  deleteDocumentRecord,
  getDocumentObject,
  insertDocument,
  linkDocumentVersion,
  listDocumentFolders,
  listDocuments,
  setDocumentPublic,
  updateDocumentGed,
} from "../documents.ts";
import {
  deleteObject,
  presignDownload,
  type Storage,
} from "../storage.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

// Upload routes keep every content type as a stream, so JSON bodies are read
// and parsed explicitly here.
async function readJsonBody(body: unknown): Promise<unknown> {
  if (body && typeof (body as Readable).pipe !== "function") return body;
  if (!body) return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of body as Readable) {
    chunks.push(Buffer.from(chunk as Buffer));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || "upload.bin";
}

export interface DocumentRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  storage: Storage;
  maxDocumentBytes: number;
  signedUrlTtlSeconds: number;
}

export function registerDocumentRoutes(
  app: FastifyInstance,
  deps: DocumentRouteDeps,
): void {
  app.post(
    "/documents",
    { bodyLimit: deps.maxDocumentBytes },
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "documents:write",
      );
      const contentLength = Number(request.headers["content-length"] ?? "0");
      if (contentLength > deps.maxDocumentBytes) {
        throw new PayloadTooLargeError();
      }
      const contentType = String(
        request.headers["content-type"] ?? "application/octet-stream",
      )
        .split(";")[0]!
        .trim()
        .toLowerCase();
      if (!isAllowedDocumentContentType(contentType)) {
        throw new BadRequestError("Unsupported document content type");
      }
      const metadata = documentUploadMetadataSchema.parse({
        title: request.headers["x-document-title"] ?? "Untitled document",
        category: request.headers["x-document-category"] ?? "other",
      });
      const filename = sanitizeFilename(
        String(request.headers["x-filename"] ?? "upload.bin"),
      );
      const body = request.body as Readable | undefined;
      if (!body || typeof body.pipe !== "function") {
        throw new BadRequestError("Expected a file body");
      }

      const documentId = randomUUID();
      const objectKey = `tenants/${context.tenantId}/${documentId}/${filename}`;
      const checksum = createHash("sha256");
      let size = 0;
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          if (size > deps.maxDocumentBytes) {
            callback(new PayloadTooLargeError());
            return;
          }
          checksum.update(chunk);
          callback(null, chunk);
        },
      });
      const upload = new Upload({
        client: deps.storage.internal,
        params: {
          Bucket: deps.storage.bucket,
          Key: objectKey,
          Body: body.pipe(meter),
          ContentType: contentType,
        },
      });
      try {
        await upload.done();
      } catch (error) {
        await upload.abort().catch(() => undefined);
        throw error;
      }
      try {
        const document = await insertDocument(
          deps.pool,
          { ...context, correlationId: request.id },
          {
            ...metadata,
            filename,
            contentType,
            sizeBytes: size,
            checksumSha256: checksum.digest("hex"),
            objectKey,
          },
        );
        return reply.code(201).send(document);
      } catch (error) {
        await deleteObject(deps.storage, objectKey).catch(() => undefined);
        throw error;
      }
    },
  );

  app.get("/documents", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:read",
    );
    const params = listParamsSchema.parse(request.query);
    const query = (request.query ?? {}) as { folderId?: string };
    const folderId = query.folderId ? z.string().uuid().parse(query.folderId) : undefined;
    return reply
      .code(200)
      .send(await listDocuments(deps.pool, context, params, folderId));
  });

  app.get("/documents/folders", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:read",
    );
    return reply
      .code(200)
      .send({ items: await listDocumentFolders(deps.pool, context) });
  });

  app.post("/documents/folders", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:write",
    );
    const body = createDocumentFolderRequestSchema.parse(
      await readJsonBody(request.body),
    );
    return reply
      .code(201)
      .send(await createDocumentFolder(deps.pool, context, body));
  });

  app.patch("/documents/:id/ged", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateDocumentGedRequestSchema.parse(
      await readJsonBody(request.body),
    );
    return reply
      .code(200)
      .send(await updateDocumentGed(deps.pool, context, id, body));
  });

  app.post("/documents/:id/link-version", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = linkDocumentVersionRequestSchema.parse(
      await readJsonBody(request.body),
    );
    return reply
      .code(200)
      .send(
        await linkDocumentVersion(deps.pool, context, id, body.previousDocumentId),
      );
  });

  app.get("/documents/:id/download-url", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    const document = await getDocumentObject(deps.pool, context, id);
    const url = await presignDownload(
      deps.storage,
      document.objectKey,
      deps.signedUrlTtlSeconds,
    );
    return reply.code(200).send({
      url,
      expiresAt: new Date(
        Date.now() + deps.signedUrlTtlSeconds * 1000,
      ).toISOString(),
    });
  });

  app.patch("/documents/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateDocumentRequestSchema.parse(
      await readJsonBody(request.body),
    );
    return reply.code(200).send(
      await setDocumentPublic(
        deps.pool,
        { ...context, correlationId: request.id },
        id,
        body.public,
      ),
    );
  });

  app.delete("/documents/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "documents:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const { objectKey } = await deleteDocumentRecord(
      deps.pool,
      { ...context, correlationId: request.id },
      id,
    );
    await deleteObject(deps.storage, objectKey).catch((error: unknown) => {
      request.log.warn(
        { err: error, objectKey },
        "object delete failed; orphan retained for lifecycle cleanup",
      );
    });
    return reply.code(204).send();
  });
}

export { DOCUMENT_CATEGORIES };
