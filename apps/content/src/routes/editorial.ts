import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  approveEditorialArticleRequestSchema,
  archiveEditorialArticleRequestSchema,
  createEditorialArticleRequestSchema,
  listParamsSchema,
  requestChangesEditorialArticleRequestSchema,
  submitEditorialArticleRequestSchema,
  updateEditorialArticleRequestSchema,
} from "@civitas/contracts";
import {
  approveEditorialArticle,
  archiveEditorialArticle,
  createEditorialArticle,
  getEditorialArticle,
  listEditorialArticles,
  listEditorialArticleRevisions,
  requestChangesEditorialArticle,
  submitEditorialArticle,
  updateEditorialArticle,
} from "../editorial.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface EditorialRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerEditorialRoutes(
  app: FastifyInstance,
  deps: EditorialRouteDeps,
): void {
  app.get("/editorial/articles", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:read",
    );
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listEditorialArticles(deps.pool, context, params));
  });

  app.post("/editorial/articles", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const body = createEditorialArticleRequestSchema.parse(request.body);
    return reply
      .code(201)
      .header("cache-control", "no-store")
      .send(await createEditorialArticle(deps.pool, context, body));
  });

  app.get("/editorial/articles/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await getEditorialArticle(deps.pool, context, id));
  });

  app.patch("/editorial/articles/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateEditorialArticleRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await updateEditorialArticle(deps.pool, context, id, body));
  });

  app.post("/editorial/articles/:id/submit", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = submitEditorialArticleRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await submitEditorialArticle(deps.pool, context, id, body));
  });

  app.post("/editorial/articles/:id/approve", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:review",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = approveEditorialArticleRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await approveEditorialArticle(deps.pool, context, id, body));
  });

  app.post("/editorial/articles/:id/request-changes", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:review",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = requestChangesEditorialArticleRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(
        await requestChangesEditorialArticle(deps.pool, context, id, body),
      );
  });

  app.post("/editorial/articles/:id/archive", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:review",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = archiveEditorialArticleRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await archiveEditorialArticle(deps.pool, context, id, body));
  });

  app.get("/editorial/articles/:id/revisions", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send({
        items: await listEditorialArticleRevisions(deps.pool, context, id),
      });
  });
}
