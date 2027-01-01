import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  createAnnouncementRequestSchema,
  createAssetRequestSchema,
  createDispatchRequestSchema,
  createFuelLogRequestSchema,
  createInvoiceRequestSchema,
  createLeaveRequestRequestSchema,
  createMaintenancePlanRequestSchema,
  createManagedContractRequestSchema,
  createSafetyReportRequestSchema,
  createVehicleRequestSchema,
  createVehicleReservationRequestSchema,
  recordAssetInspectionRequestSchema,
} from "@civitas/contracts";
import {
  NotFoundError,
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  backofficeSummaryToCsv,
  createAnnouncement,
  createAsset,
  createDispatch,
  createFuelLog,
  createInvoice,
  createLeaveRequest,
  createMaintenancePlan,
  createManagedContract,
  createSafetyReport,
  createVehicle,
  createVehicleReservation,
  decideLeaveRequest,
  getBackofficeSummary,
  getWorkOrderCosts,
  listAnnouncements,
  listAssets,
  listContractsExpiringSoon,
  listDispatches,
  listInvoices,
  listLeaveRequests,
  listMaintenanceDue,
  listManagedContracts,
  listMyLeaveRequests,
  listStockAlerts,
  listVehicleExpiries,
  listVehicles,
  recordAssetInspection,
  signDispatch,
  verifyDispatch,
} from "../backoffice.ts";

export interface BackofficeRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  paymentsMbEntity: string;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const decideLeaveSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  decisionNote: z.string().trim().max(1000).optional(),
});

export function registerBackofficeRoutes(
  app: FastifyInstance,
  deps: BackofficeRouteDeps,
): void {
  // Assets
  app.post("/backoffice/assets", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createAssetRequestSchema.parse(request.body);
    return reply.code(201).send(await createAsset(deps.pool, context, body));
  });
  app.get("/backoffice/assets", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listAssets(deps.pool, context) });
  });
  app.post("/backoffice/assets/maintenance-plans", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createMaintenancePlanRequestSchema.parse(request.body);
    return reply.code(201).send(await createMaintenancePlan(deps.pool, context, body));
  });
  app.post("/backoffice/assets/inspections", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = recordAssetInspectionRequestSchema.parse(request.body);
    return reply.code(201).send(await recordAssetInspection(deps.pool, context, body));
  });
  app.get("/backoffice/assets/maintenance-due", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listMaintenanceDue(deps.pool, context) });
  });

  // Fleet
  app.post("/backoffice/vehicles", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createVehicleRequestSchema.parse(request.body);
    return reply.code(201).send(await createVehicle(deps.pool, context, body));
  });
  app.get("/backoffice/vehicles", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listVehicles(deps.pool, context) });
  });
  app.get("/backoffice/vehicles/expiries", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listVehicleExpiries(deps.pool, context) });
  });
  app.post("/backoffice/vehicles/fuel-logs", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createFuelLogRequestSchema.parse(request.body);
    return reply.code(201).send(await createFuelLog(deps.pool, context, body));
  });
  app.post("/backoffice/vehicles/reservations", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createVehicleReservationRequestSchema.parse(request.body);
    return reply.code(201).send(await createVehicleReservation(deps.pool, context, body));
  });

  // Dispatches
  app.post("/backoffice/dispatches", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createDispatchRequestSchema.parse(request.body);
    return reply.code(201).send(await createDispatch(deps.pool, context, body));
  });
  app.get("/backoffice/dispatches", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listDispatches(deps.pool, context) });
  });
  app.post("/backoffice/dispatches/:id/sign", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Dispatch not found");
    return reply.code(200).send(await signDispatch(deps.pool, context, parsed.data.id));
  });
  app.get("/backoffice/dispatches/:id/verify", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Dispatch not found");
    return reply.code(200).send(await verifyDispatch(deps.pool, context, parsed.data.id));
  });

  // Treasury
  app.post("/backoffice/invoices", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    const body = createInvoiceRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createInvoice(deps.pool, context, body, deps.paymentsMbEntity));
  });
  app.get("/backoffice/invoices", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    return reply.code(200).send({ items: await listInvoices(deps.pool, context) });
  });

  // Managed contracts
  app.post("/backoffice/contracts", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createManagedContractRequestSchema.parse(request.body);
    return reply.code(201).send(await createManagedContract(deps.pool, context, body));
  });
  app.get("/backoffice/contracts", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listManagedContracts(deps.pool, context) });
  });
  app.get("/backoffice/contracts/expiring", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listContractsExpiringSoon(deps.pool, context) });
  });

  // Employee portal
  app.post("/backoffice/leave-requests", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const body = createLeaveRequestRequestSchema.parse(request.body);
    return reply.code(201).send(await createLeaveRequest(deps.pool, context, body));
  });
  app.get("/backoffice/leave-requests/mine", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listMyLeaveRequests(deps.pool, context) });
  });
  app.get("/backoffice/leave-requests", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    return reply.code(200).send({ items: await listLeaveRequests(deps.pool, context) });
  });
  app.post("/backoffice/leave-requests/:id/decide", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Leave request not found");
    const body = decideLeaveSchema.parse(request.body);
    return reply
      .code(200)
      .send(await decideLeaveRequest(deps.pool, context, parsed.data.id, body));
  });
  app.post("/backoffice/announcements", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createAnnouncementRequestSchema.parse(request.body);
    return reply.code(201).send(await createAnnouncement(deps.pool, context, body));
  });
  app.get("/backoffice/announcements", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listAnnouncements(deps.pool, context) });
  });
  app.post("/backoffice/safety-reports", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const body = createSafetyReportRequestSchema.parse(request.body);
    return reply.code(201).send(await createSafetyReport(deps.pool, context, body));
  });

  // Stock alerts + work-order costs + BI
  app.get("/backoffice/stock-alerts", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listStockAlerts(deps.pool, context) });
  });
  app.get("/backoffice/work-orders/:id/costs", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Work order not found");
    return reply.code(200).send(await getWorkOrderCosts(deps.pool, context, parsed.data.id));
  });
  app.get("/backoffice/bi/summary", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send(await getBackofficeSummary(deps.pool, context));
  });
  app.get("/backoffice/bi/summary.csv", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    const summary = await getBackofficeSummary(deps.pool, context);
    return reply
      .code(200)
      .headers({ "content-disposition": 'attachment; filename="bi-summary.csv"' })
      .type("text/csv; charset=utf-8")
      .send(backofficeSummaryToCsv(summary));
  });
}
