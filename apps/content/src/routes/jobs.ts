import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  closeJobPostingRequestSchema,
  createJobPostingRequestSchema,
  listParamsSchema,
  publishJobPostingRequestSchema,
  updateJobPostingRequestSchema,
} from "@civitas/contracts";
import {
  closeJobPosting,
  createJobPosting,
  getJobPosting,
  listJobPostings,
  publishJobPosting,
  updateJobPosting,
} from "../jobs.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface JobRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerJobRoutes(
  app: FastifyInstance,
  deps: JobRouteDeps,
): void {
  app.get("/jobs", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:read",
    );
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listJobPostings(deps.pool, context, params));
  });

  app.post("/jobs", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const body = createJobPostingRequestSchema.parse(request.body);
    return reply
      .code(201)
      .header("cache-control", "no-store")
      .send(await createJobPosting(deps.pool, context, body));
  });

  app.get("/jobs/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await getJobPosting(deps.pool, context, id));
  });

  app.patch("/jobs/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateJobPostingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await updateJobPosting(deps.pool, context, id, body));
  });

  app.post("/jobs/:id/publish", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = publishJobPostingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await publishJobPosting(deps.pool, context, id, body));
  });

  app.post("/jobs/:id/close", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = closeJobPostingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await closeJobPosting(deps.pool, context, id, body));
  });
}
