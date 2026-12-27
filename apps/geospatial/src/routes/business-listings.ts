import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  archiveBusinessListingRequestSchema,
  createBusinessListingRequestSchema,
  listParamsSchema,
  publishBusinessListingRequestSchema,
  updateBusinessListingRequestSchema,
} from "@civitas/contracts";
import {
  archiveBusinessListing,
  createBusinessListing,
  getBusinessListing,
  listBusinessListings,
  publishBusinessListing,
  updateBusinessListing,
} from "../business-listings.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface BusinessListingRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerBusinessListingRoutes(
  app: FastifyInstance,
  deps: BusinessListingRouteDeps,
): void {
  app.get("/business-listings", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:read",
    );
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listBusinessListings(deps.pool, context, params));
  });

  app.post("/business-listings", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:write",
    );
    const body = createBusinessListingRequestSchema.parse(request.body);
    return reply
      .code(201)
      .header("cache-control", "no-store")
      .send(await createBusinessListing(deps.pool, context, body));
  });

  app.get("/business-listings/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await getBusinessListing(deps.pool, context, id));
  });

  app.patch("/business-listings/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateBusinessListingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await updateBusinessListing(deps.pool, context, id, body));
  });

  app.post("/business-listings/:id/publish", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = publishBusinessListingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await publishBusinessListing(deps.pool, context, id, body));
  });

  app.post("/business-listings/:id/archive", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = archiveBusinessListingRequestSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await archiveBusinessListing(deps.pool, context, id, body));
  });
}
