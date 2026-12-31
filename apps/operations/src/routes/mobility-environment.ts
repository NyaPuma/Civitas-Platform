import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  createAnimalRequestSchema,
  createEnergyReadingRequestSchema,
  createLightingAssetRequestSchema,
  createParkingPermitRequestSchema,
  createPublicWorkRequestSchema,
  createSchoolRouteRequestSchema,
  createSensorRequestSchema,
  createSpaceLicenceRequestSchema,
  createWaterQualityReadingRequestSchema,
  createWasteScheduleRequestSchema,
  listParamsSchema,
  sensorReadingInputSchema,
  updateAnimalRequestSchema,
} from "@civitas/contracts";
import {
  createLightingAsset,
  createParkingPermit,
  createPublicWork,
  createSchoolRoute,
  createSpaceLicence,
  listLightingAssets,
  listParkingPermits,
  listPublicWorks,
  listSchoolRoutes,
  listSpaceLicences,
} from "../mobility.ts";
import {
  createAnimal,
  createEnergyReading,
  createSensor,
  createWaterQualityReading,
  createWasteSchedule,
  ingestSensorReading,
  listAnimals,
  listBurningRequests,
  listBulkyPickups,
  listEnergyReadings,
  listPublicWaterQuality,
  listWasteSchedules,
  updateAnimalStatus,
  updateBulkyPickupStatus,
  updateBurningStatus,
} from "../environment.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });
const bulkyStatusSchema = z.object({
  status: z.enum(["requested", "scheduled", "collected", "cancelled"]),
  scheduledOn: z.string().date().optional(),
});
const burningStatusSchema = z.object({
  status: z.enum(["pending", "authorized", "denied", "completed"]),
});

export interface MobilityEnvironmentRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  /** Host-resolved tenant for public sensor ingestion. */
  resolveTenantForIngestion: (
    host: string | undefined,
  ) => Promise<{ tenantId: string } | null>;
}

export function registerMobilityEnvironmentRoutes(
  app: FastifyInstance,
  deps: MobilityEnvironmentRouteDeps,
): void {
  const read = "incidents:read";
  const write = "incidents:write";

  app.post("/mobility/parking-permits", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createParkingPermitRequestSchema.parse(request.body);
    return reply.code(201).send(await createParkingPermit(deps.pool, context, body));
  });
  app.get("/mobility/parking-permits", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listParkingPermits(deps.pool, context, params));
  });

  app.post("/mobility/school-routes", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createSchoolRouteRequestSchema.parse(request.body);
    return reply.code(201).send(await createSchoolRoute(deps.pool, context, body));
  });
  app.get("/mobility/school-routes", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listSchoolRoutes(deps.pool, context, params));
  });

  app.post("/mobility/public-works", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createPublicWorkRequestSchema.parse(request.body);
    return reply.code(201).send(await createPublicWork(deps.pool, context, body));
  });
  app.get("/mobility/public-works", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listPublicWorks(deps.pool, context, params));
  });

  app.post("/mobility/space-licences", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createSpaceLicenceRequestSchema.parse(request.body);
    return reply.code(201).send(await createSpaceLicence(deps.pool, context, body));
  });
  app.get("/mobility/space-licences", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listSpaceLicences(deps.pool, context, params));
  });

  app.post("/mobility/lighting", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createLightingAssetRequestSchema.parse(request.body);
    return reply.code(201).send(await createLightingAsset(deps.pool, context, body));
  });
  app.get("/mobility/lighting", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listLightingAssets(deps.pool, context, params));
  });

  app.post("/environment/waste-schedules", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createWasteScheduleRequestSchema.parse(request.body);
    return reply.code(201).send(await createWasteSchedule(deps.pool, context, body));
  });
  app.get("/environment/waste-schedules", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listWasteSchedules(deps.pool, context, params));
  });

  app.get("/environment/bulky-pickups", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listBulkyPickups(deps.pool, context, params));
  });
  app.patch("/environment/bulky-pickups/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const { id } = idParamsSchema.parse(request.params);
    const body = bulkyStatusSchema.parse(request.body);
    await updateBulkyPickupStatus(deps.pool, context, id, body.status, body.scheduledOn);
    return reply.code(204).send();
  });

  app.post("/environment/water-quality", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createWaterQualityReadingRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createWaterQualityReading(deps.pool, context, body));
  });
  app.get("/environment/water-quality", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .send(await listPublicWaterQuality(deps.pool, context.tenantId, params));
  });

  app.post("/environment/animals", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createAnimalRequestSchema.parse(request.body);
    return reply.code(201).send(await createAnimal(deps.pool, context, body));
  });
  app.get("/environment/animals", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listAnimals(deps.pool, context, params));
  });
  app.patch("/environment/animals/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const { id } = idParamsSchema.parse(request.params);
    const body = updateAnimalRequestSchema.parse(request.body);
    return reply.code(200).send(await updateAnimalStatus(deps.pool, context, id, body.status));
  });

  app.post("/environment/energy", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createEnergyReadingRequestSchema.parse(request.body);
    return reply.code(201).send(await createEnergyReading(deps.pool, context, body));
  });
  app.get("/environment/energy", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listEnergyReadings(deps.pool, context, params));
  });

  app.post("/environment/sensors", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const body = createSensorRequestSchema.parse(request.body);
    return reply.code(201).send(await createSensor(deps.pool, context, body));
  });

  app.post("/environment/sensors/readings", async (request, reply) => {
    const host =
      (request.headers["x-forwarded-host"] as string | undefined) ??
      request.headers.host;
    const tenant = await deps.resolveTenantForIngestion(host);
    if (!tenant) {
      return reply.code(404).send({
        error: { code: "not_found", message: "Unknown tenant" },
      });
    }
    const body = sensorReadingInputSchema.parse(request.body);
    const result = await ingestSensorReading(deps.pool, tenant.tenantId, body);
    return reply.code(201).send(result);
  });

  app.get("/environment/burning", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, read);
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listBurningRequests(deps.pool, context, params));
  });
  app.patch("/environment/burning/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, write);
    const { id } = idParamsSchema.parse(request.params);
    const body = burningStatusSchema.parse(request.body);
    return reply
      .code(200)
      .send(await updateBurningStatus(deps.pool, context, id, body.status));
  });
}
