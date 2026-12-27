import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import { NotFoundError } from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { listParamsSchema } from "@civitas/contracts";
import { listPublicDocuments } from "../documents.ts";
import { presignDownload, type Storage } from "../storage.ts";

export interface PublicRouteDeps {
  pool: Pool;
  storage: Storage;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  signedUrlTtlSeconds: number;
}

/**
 * Unauthenticated read path: only documents explicitly published by the
 * tenant are listed, and each gets a short-lived signed URL.
 */
export function registerPublicRoutes(
  app: FastifyInstance,
  deps: PublicRouteDeps,
): void {
  app.get("/public/documents", async (request, reply) => {
    const host = requestHost({
      host: request.headers.host,
      forwardedHost: request.headers["x-forwarded-host"] as string | undefined,
      trustProxy: deps.trustProxy,
    });
    if (!host) throw new NotFoundError("Unknown tenant");
    let tenant;
    try {
      tenant = await deps.resolveTenant(host);
    } catch {
      throw new NotFoundError("Unknown tenant");
    }
    if (!tenant || tenant.status !== "active") {
      throw new NotFoundError("Unknown tenant");
    }
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicDocuments(
      deps.pool,
      tenant.tenantId,
      params,
    );
    const expiresAt = new Date(
      Date.now() + deps.signedUrlTtlSeconds * 1000,
    ).toISOString();
    const items = await Promise.all(
      result.items.map(async (document) => ({
        id: document.id,
        title: document.title,
        category: document.category,
        filename: document.filename,
        sizeBytes: document.sizeBytes,
        url: await presignDownload(
          deps.storage,
          document.objectKey,
          deps.signedUrlTtlSeconds,
        ),
        expiresAt,
      })),
    );
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send({
        tenantName: tenant.name ?? tenant.slug ?? "",
        items,
        pagination: result.pagination,
      });
  });
}
