import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  OPEN_DATA_MAX_LIST_LIMIT,
  openDataDatasetInputSchema,
  openDataDatasetUpdateSchema,
  openDataPublicationStateSchema,
} from "@civitas/contracts";
import {
  createOpenDataDataset,
  getStaffOpenDataDataset,
  listStaffOpenDataDatasets,
  previewOpenDataDataset,
  transitionOpenDataDataset,
  updateOpenDataDataset,
} from "../open-data.ts";

const DATASETS = "/open-data/datasets";
const idParamsSchema = z.object({ id: z.string().uuid() });
const expectedVersionSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
const updateDatasetSchema = openDataDatasetUpdateSchema
  .extend({ expectedVersion: z.number().int().positive() })
  .refine(
    (value) =>
      Object.entries(value).some(
        ([key, entry]) => key !== "expectedVersion" && entry !== undefined,
      ),
    { message: "Supply at least one dataset change" },
  );
const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(OPEN_DATA_MAX_LIST_LIMIT).default(
    OPEN_DATA_DEFAULT_LIST_LIMIT,
  ),
  offset: z.coerce.number().int().nonnegative().default(0),
  status: openDataPublicationStateSchema.optional(),
  q: z.string().trim().max(200).optional(),
});

export interface OpenDataRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerOpenDataRoutes(
  app: FastifyInstance,
  deps: OpenDataRouteDeps,
): void {
  app.get(DATASETS, async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:read",
    );
    const query = listQuerySchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listStaffOpenDataDatasets(deps.pool, context, query));
  });

  app.post(DATASETS, async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:write",
    );
    const body = openDataDatasetInputSchema.parse(request.body);
    return reply
      .code(201)
      .header("cache-control", "no-store")
      .send(await createOpenDataDataset(deps.pool, context, body));
  });

  app.get(`${DATASETS}/:id`, async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await getStaffOpenDataDataset(deps.pool, context, id));
  });

  app.patch(`${DATASETS}/:id`, async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const { expectedVersion, ...input } = updateDatasetSchema.parse(
      request.body,
    );
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(
        await updateOpenDataDataset(
          deps.pool,
          context,
          id,
          input,
          expectedVersion,
        ),
      );
  });

  const preview = async (request: FastifyRequest, reply: FastifyReply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await previewOpenDataDataset(deps.pool, context, id));
  };
  app.get(`${DATASETS}/:id/preview`, preview);
  app.post(`${DATASETS}/:id/preview`, preview);

  app.post(`${DATASETS}/:id/publish`, async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const { expectedVersion } = expectedVersionSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(
        await transitionOpenDataDataset(
          deps.pool,
          context,
          id,
          "publish",
          expectedVersion,
        ),
      );
  });

  app.post(`${DATASETS}/:id/withdraw`, async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const { expectedVersion } = expectedVersionSchema.parse(request.body);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(
        await transitionOpenDataDataset(
          deps.pool,
          context,
          id,
          "withdraw",
          expectedVersion,
        ),
      );
  });
}
