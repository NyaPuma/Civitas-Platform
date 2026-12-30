import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  addPlanChecklistItemRequestSchema,
  createEmergencyPlanRequestSchema,
  createOperationLogEntryRequestSchema,
  createRoadClosureRequestSchema,
  createShiftRequestSchema,
  createStockItemRequestSchema,
  createStockMovementRequestSchema,
  createVolunteerRequestSchema,
  createVulnerableContactRequestSchema,
  createWorkOrderRequestSchema,
  listParamsSchema,
  updateEmergencyPlanRequestSchema,
  updateVolunteerRequestSchema,
  updateWorkOrderRequestSchema,
  upsertIncidentReportRequestSchema,
} from "@civitas/contracts";
import {
  addPlanChecklistItem,
  createEmergencyPlan,
  createOperationLogEntry,
  createRoadClosure,
  createShift,
  createVolunteer,
  createWorkOrder,
  getEmergencyPlan,
  getIncidentAar,
  listEmergencyPlans,
  listOperationLog,
  listOperationLogForExport,
  listRoadClosures,
  listShifts,
  listVolunteers,
  listWorkOrders,
  operationLogToCsv,
  setPlanChecklistItemDone,
  updateEmergencyPlan,
  updateVolunteer,
  updateWorkOrder,
  upsertIncidentReport,
} from "../civil-protection.ts";
import {
  createStockItem,
  createStockMovement,
  listStockItems,
  listStockMovements,
} from "../stock.ts";
import {
  createVulnerableContact,
  listVulnerableContacts,
} from "../vulnerable.ts";
import { buildCapXml } from "../cap.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });
const incidentParamsSchema = z.object({ incidentId: z.string().uuid() });
const checklistParamsSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
});
const itemDoneBodySchema = z.object({ done: z.boolean() });
const logQuerySchema = z.object({
  incidentId: z.string().uuid().optional(),
});
const itemParamsSchema = z.object({ itemId: z.string().uuid() });

export interface CivilProtectionRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  /** AES-256-GCM key for vulnerable-contact fields; empty → 503 on use. */
  fieldEncryptionKeyBase64?: string;
}

export function registerCivilProtectionRoutes(
  app: FastifyInstance,
  deps: CivilProtectionRouteDeps,
): void {
  const key = deps.fieldEncryptionKeyBase64 ?? "";

  // ─── Operation log ───
  app.post("/protection/log", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createOperationLogEntryRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createOperationLogEntry(deps.pool, context, body));
  });

  app.get("/protection/log", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const params = listParamsSchema.parse(request.query);
    const { incidentId } = logQuerySchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listOperationLog(deps.pool, context, params, incidentId));
  });

  app.get("/protection/log/export.csv", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const entries = await listOperationLogForExport(deps.pool, context);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="operation-log.csv"')
      .send(operationLogToCsv(entries));
  });

  // ─── Emergency plans ───
  app.post("/protection/plans", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createEmergencyPlanRequestSchema.parse(request.body);
    return reply.code(201).send(await createEmergencyPlan(deps.pool, context, body));
  });

  app.get("/protection/plans", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send({ items: await listEmergencyPlans(deps.pool, context) });
  });

  app.get("/protection/plans/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const { id } = idParamsSchema.parse(request.params);
    return reply.code(200).send(await getEmergencyPlan(deps.pool, context, id));
  });

  app.patch("/protection/plans/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = updateEmergencyPlanRequestSchema.parse(request.body);
    return reply.code(200).send(await updateEmergencyPlan(deps.pool, context, id, body));
  });

  app.post("/protection/plans/:id/checklist", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = addPlanChecklistItemRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await addPlanChecklistItem(deps.pool, context, id, body));
  });

  app.patch(
    "/protection/plans/:id/checklist/:itemId",
    async (request, reply) => {
      const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
      const { id, itemId } = checklistParamsSchema.parse(request.params);
      const body = itemDoneBodySchema.parse(request.body);
      return reply
        .code(200)
        .send(await setPlanChecklistItemDone(deps.pool, context, id, itemId, body.done));
    },
  );

  app.get("/protection/plans/:id/cap", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const { id } = idParamsSchema.parse(request.params);
    const plan = await getEmergencyPlan(deps.pool, context, id);
    const xml = buildCapXml({
      title: plan.title,
      body: plan.body || plan.title,
      activationLevel: plan.activationLevel,
      tenantName: plan.code,
    });
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .header("content-type", "application/cap+xml; charset=utf-8")
      .send(xml);
  });

  // ─── Shifts ───
  app.post("/protection/shifts", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createShiftRequestSchema.parse(request.body);
    return reply.code(201).send(await createShift(deps.pool, context, body));
  });

  app.get("/protection/shifts", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listShifts(deps.pool, context, params));
  });

  // ─── Volunteers ───
  app.post("/protection/volunteers", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createVolunteerRequestSchema.parse(request.body);
    return reply.code(201).send(await createVolunteer(deps.pool, context, body));
  });

  app.get("/protection/volunteers", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listVolunteers(deps.pool, context, params));
  });

  app.patch("/protection/volunteers/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = updateVolunteerRequestSchema.parse(request.body);
    return reply.code(200).send(await updateVolunteer(deps.pool, context, id, body));
  });

  // ─── Stock ───
  app.post("/protection/stock/items", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createStockItemRequestSchema.parse(request.body);
    return reply.code(201).send(await createStockItem(deps.pool, context, body));
  });

  app.get("/protection/stock/items", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listStockItems(deps.pool, context, params));
  });

  app.post("/protection/stock/movements", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createStockMovementRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createStockMovement(deps.pool, context, body));
  });

  app.get("/protection/stock/items/:itemId/movements", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const { itemId } = itemParamsSchema.parse(request.params);
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .send(await listStockMovements(deps.pool, context, itemId, params));
  });

  // ─── Vulnerable contacts (restricted permission, encrypted fields) ───
  app.post("/protection/vulnerable", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "protection:sensitive",
    );
    const body = createVulnerableContactRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createVulnerableContact(deps.pool, context, key, body));
  });

  app.get("/protection/vulnerable", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "protection:sensitive",
    );
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listVulnerableContacts(deps.pool, context, key, params));
  });

  // ─── Road closures (staff) ───
  app.post("/protection/road-closures", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createRoadClosureRequestSchema.parse(request.body);
    return reply.code(201).send(await createRoadClosure(deps.pool, context, body));
  });

  app.get("/protection/road-closures", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listRoadClosures(deps.pool, context, params));
  });

  // ─── Work orders ───
  app.post("/work-orders", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createWorkOrderRequestSchema.parse(request.body);
    return reply.code(201).send(await createWorkOrder(deps.pool, context, body));
  });

  app.get("/work-orders", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const params = listParamsSchema.parse(request.query);
    return reply.code(200).send(await listWorkOrders(deps.pool, context, params));
  });

  app.patch("/work-orders/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = updateWorkOrderRequestSchema.parse(request.body);
    return reply.code(200).send(await updateWorkOrder(deps.pool, context, id, body));
  });

  // ─── After-action reports ───
  app.get("/incidents/:incidentId/aar", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const { incidentId } = incidentParamsSchema.parse(request.params);
    return reply.code(200).send(await getIncidentAar(deps.pool, context, incidentId));
  });

  app.put("/incidents/:incidentId/aar", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const { incidentId } = incidentParamsSchema.parse(request.params);
    const body = upsertIncidentReportRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await upsertIncidentReport(deps.pool, context, incidentId, body));
  });
}
