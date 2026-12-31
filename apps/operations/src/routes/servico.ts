import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  REPORT_CATEGORIES,
  bookAppointmentRequestSchema,
  createAppointmentServiceRequestSchema,
  createComplaintRequestSchema,
  createCsatRequestSchema,
  createPaymentReferenceRequestSchema,
  createServiceFormRequestSchema,
  createServiceRequestMessageSchema,
  paymentStatusRequestSchema,
  publicReportRequestSchema,
  serviceRequestStatusRequestSchema,
  submitServiceRequestSchema,
  type ReportCategory,
} from "@civitas/contracts";
import {
  BadRequestError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  requirePrincipal,
  type QuotaBackend,
  type QuotaResult,
  type TokenVerifier,
} from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { canonicalTrackingCodeFor, createPublicReport } from "../incidents.ts";
import {
  addCitizenMessage,
  bookAppointment,
  createAppointmentService,
  createComplaint,
  createCsat,
  createPaymentReference,
  createServiceForm,
  createServiceRequestDraft,
  getComplaintMetrics,
  getCsatMetrics,
  getOpen311Request,
  getPaymentByReference,
  getServiceRequestStatus,
  isValidMbReference,
  listActiveServiceForms,
  listAppointmentBookings,
  listAppointmentServices,
  listComplaints,
  listServiceForms,
  listServiceRequests,
  markPaymentByEntityReference,
  respondComplaint,
  submitServiceRequest,
  submitServiceRequestDraft,
  transitionAppointmentBooking,
  transitionServiceRequest,
  updateServiceRequestDraft,
} from "../servico.ts";

export interface ServicoRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  publicReportQuota: QuotaBackend;
  publicReportGlobalQuota: QuotaBackend;
  publicTrackQuota: QuotaBackend;
  publicTrackGlobalQuota: QuotaBackend;
  publicReportSlaHours: number;
  paymentsCallbackSecret: string;
  paymentsMbEntity: string;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const transitionRequestSchema = z.object({
  status: z.enum([
    "in_review",
    "missing_info",
    "answered",
    "concluded",
    "rejected",
  ]),
  answer: z.string().trim().max(5000).optional(),
  message: z.string().trim().min(1).max(5000).optional(),
  deadlineDays: z.number().int().min(1).max(90).optional(),
});
const transitionBookingSchema = z.object({
  status: z.enum(["checked_in", "completed", "cancelled", "no_show"]),
});
const respondComplaintSchema = z.object({
  status: z.enum(["in_review", "answered", "concluded"]),
  answer: z.string().trim().max(5000).optional(),
});
const draftUpdateSchema = submitServiceRequestSchema.partial();
const paymentCallbackSchema = z.object({
  tenantId: z.string().uuid(),
  entity: z.string().trim().min(5).max(5),
  reference: z.string().trim().min(9).max(9),
  status: z.enum(["paid", "failed"]),
});

type PublicQuotaKind = "report" | "track";

export function registerServicoRoutes(
  app: FastifyInstance,
  deps: ServicoRouteDeps,
): void {
  async function resolveTenantId(request: {
    headers: Record<string, unknown>;
  }): Promise<string> {
    const host = requestHost({
      host: request.headers.host as string | undefined,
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
    return tenant.tenantId;
  }

  async function consumeQuota(
    request: Parameters<typeof clientAddressOf>[0],
    tenantId: string,
    kind: PublicQuotaKind,
  ): Promise<void> {
    const perIp = kind === "report" ? deps.publicReportQuota : deps.publicTrackQuota;
    const global =
      kind === "report" ? deps.publicReportGlobalQuota : deps.publicTrackGlobalQuota;
    let decision: QuotaResult;
    try {
      decision = await perIp.consume(`${tenantId}:${clientAddressOf(request)}`);
      if (decision.allowed) decision = await global.consume(tenantId);
    } catch {
      return; // fail open like the public report path; moderation bounds damage
    }
    if (!decision.allowed) throw new RateLimitError(decision.retryAfterSeconds);
  }

  // ─── Staff ───

  app.get("/servico/forms", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listServiceForms(deps.pool, context) });
  });

  app.post("/servico/forms", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createServiceFormRequestSchema.parse(request.body);
    return reply.code(201).send(await createServiceForm(deps.pool, context, body));
  });

  app.get("/servico/requests", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listServiceRequests(deps.pool, context) });
  });

  app.post("/servico/requests/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Request not found");
    const body = transitionRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await transitionServiceRequest(deps.pool, context, parsed.data.id, body));
  });

  app.post("/servico/appointment-services", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createAppointmentServiceRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createAppointmentService(deps.pool, context, body));
  });

  app.get("/servico/bookings", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listAppointmentBookings(deps.pool, context) });
  });

  app.post("/servico/bookings/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Booking not found");
    const body = transitionBookingSchema.parse(request.body);
    return reply
      .code(200)
      .send(
        await transitionAppointmentBooking(deps.pool, context, parsed.data.id, body.status),
      );
  });

  app.post("/servico/payments", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "admin:manage");
    const body = createPaymentReferenceRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(
        await createPaymentReference(deps.pool, context, body, deps.paymentsMbEntity),
      );
  });

  app.get("/servico/complaints", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listComplaints(deps.pool, context) });
  });

  app.get("/servico/complaints/metrics", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send(await getComplaintMetrics(deps.pool, context));
  });

  app.post("/servico/complaints/:id/respond", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Complaint not found");
    const body = respondComplaintSchema.parse(request.body);
    return reply
      .code(200)
      .send(await respondComplaint(deps.pool, context, parsed.data.id, body));
  });

  app.get("/servico/csat-metrics", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send(await getCsatMetrics(deps.pool, context));
  });

  // ─── Public: forms & requests ───

  app.get("/public/servico/forms", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listActiveServiceForms(deps.pool, tenantId) });
  });

  app.post("/public/servico/requests", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = submitServiceRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId, "report");
    return reply.code(201).send(await submitServiceRequest(deps.pool, tenantId, body));
  });

  app.post("/public/servico/requests/drafts", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = submitServiceRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId, "report");
    return reply
      .code(201)
      .send(await createServiceRequestDraft(deps.pool, tenantId, body));
  });

  app.patch("/public/servico/requests/drafts/:code", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const code = (request.params as { code: string }).code;
    const token = request.headers["x-draft-token"];
    if (typeof token !== "string") throw new BadRequestError("Draft token required");
    const body = draftUpdateSchema.parse(request.body);
    return reply
      .code(200)
      .send(await updateServiceRequestDraft(deps.pool, tenantId, code, token, body));
  });

  app.post("/public/servico/requests/drafts/:code/submit", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const code = (request.params as { code: string }).code;
    const token = request.headers["x-draft-token"];
    if (typeof token !== "string") throw new BadRequestError("Draft token required");
    return reply
      .code(200)
      .send(await submitServiceRequestDraft(deps.pool, tenantId, code, token));
  });

  app.post("/public/servico/requests/status", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = serviceRequestStatusRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId, "track");
    return reply
      .code(200)
      .send(await getServiceRequestStatus(deps.pool, tenantId, body.code, body.email));
  });

  app.post("/public/servico/requests/messages", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createServiceRequestMessageSchema.parse(request.body);
    await consumeQuota(request, tenantId, "report");
    return reply
      .code(201)
      .send(
        await addCitizenMessage(deps.pool, tenantId, body.code, body.email, body.body),
      );
  });

  // ─── Public: appointments ───

  app.get("/public/appointments/services", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listAppointmentServices(deps.pool, tenantId) });
  });

  app.post("/public/appointments", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = bookAppointmentRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId, "report");
    return reply.code(201).send(await bookAppointment(deps.pool, tenantId, body));
  });

  // ─── Public: payments ───

  app.post("/public/payments/status", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = paymentStatusRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId, "track");
    return reply
      .code(200)
      .send(await getPaymentByReference(deps.pool, tenantId, body.reference));
  });

  app.post("/servico/payments/callback", async (request, reply) => {
    if (!deps.paymentsCallbackSecret) {
      throw new ServiceUnavailableError(
        "Payment callbacks require PAYMENTS_CALLBACK_SECRET on this deployment",
      );
    }
    const body = paymentCallbackSchema.parse(request.body);
    const expected = createHmac("sha256", deps.paymentsCallbackSecret)
      .update(`${body.tenantId}.${body.entity}.${body.reference}.${body.status}`)
      .digest("hex");
    const provided = request.headers["x-payment-signature"];
    const valid =
      typeof provided === "string" &&
      provided.length === expected.length &&
      timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
    if (!valid) throw new BadRequestError("Invalid payment signature");
    if (!isValidMbReference(body.reference)) {
      throw new BadRequestError("Invalid reference check digit");
    }
    return reply.code(200).send(
      await markPaymentByEntityReference(
        deps.pool,
        body.tenantId,
        body.entity,
        body.reference,
        body.status,
      ),
    );
  });

  // ─── Public: complaints & CSAT ───

  app.post("/public/complaints", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createComplaintRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId, "report");
    return reply.code(201).send(await createComplaint(deps.pool, tenantId, body));
  });

  app.post("/public/csat", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createCsatRequestSchema.parse(request.body);
    await consumeQuota(request, tenantId, "report");
    return reply.code(201).send(await createCsat(deps.pool, tenantId, body));
  });

  // ─── Open311 v2 ───

  app.get("/.well-known/open311/v2/discovery", async (request, reply) => {
    await resolveTenantId(request);
    const host =
      (request.headers["x-forwarded-host"] as string | undefined) ??
      (request.headers.host as string | undefined) ??
      "";
    const base = `http://${host.split(",")[0]!.trim()}`;
    return reply.code(200).send({
      current_time: new Date().toISOString(),
      contacts_url: `${base}/public/open311/contacts`,
      services_url: `${base}/public/open311/services.json`,
      version: "2.0",
    });
  });

  app.get("/public/open311/services.json", async (request, reply) => {
    await resolveTenantId(request);
    const services = REPORT_CATEGORIES.map((code: ReportCategory) => ({
      service_code: code,
      service_name: code,
      description: `Report category ${code}`,
      type: "realtime",
      keywords: "311,municipal",
      group: "municipal-services",
    }));
    return reply.code(200).send({ services });
  });

  app.get("/public/open311/contacts", async (request, reply) => {
    await resolveTenantId(request);
    return reply.code(200).send({ contacts: [] });
  });

  app.get("/public/open311/requests/:id.json", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const id = (request.params as { id: string }).id;
    const canonical = canonicalTrackingCodeFor(id);
    if (!canonical) throw new NotFoundError("Request not found");
    const info = await getOpen311Request(deps.pool, tenantId, canonical);
    return reply.code(200).send({
      request: {
        service_request_id: info.serviceRequestId,
        status: info.status,
        status_notes: info.statusNotes ?? "",
        service_code: "311",
        requested_datetime: info.requestedAt,
        updated_datetime: info.updatedAt,
        expected_datetime: info.updatedAt,
      },
    });
  });

  app.post("/public/open311/requests.json", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    await consumeQuota(request, tenantId, "report");
    const raw =
      typeof request.body === "string"
        ? Object.fromEntries(new URLSearchParams(request.body))
        : (request.body as Record<string, unknown>) ?? {};
    const serviceCode = String(raw.service_code ?? raw.serviceCode ?? "other");
    const category = (REPORT_CATEGORIES as readonly string[]).includes(serviceCode)
      ? (serviceCode as ReportCategory)
      : "other";
    const lat = Number(raw.lat ?? raw.latitude);
    const lon = Number(raw.long ?? raw.lon ?? raw.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new BadRequestError("lat and long are required");
    }
    const input = publicReportRequestSchema.parse({
      category,
      text: String(raw.description ?? "").slice(0, 2000) || undefined,
      geometry: { lon, lat },
    });
    const created = await createPublicReport(deps.pool, tenantId, input, String(request.id), {
      slaHours: deps.publicReportSlaHours,
    });
    return reply.code(201).send({
      service_request_id: created.trackingCode,
      token: created.reference,
      service_notice: null,
    });
  });
}

function clientAddressOf(request: {
  headers: Record<string, unknown>;
  ip?: string;
}): string {
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded) {
    return forwarded.split(",")[0]!.trim();
  }
  return request.ip ?? "unknown";
}
