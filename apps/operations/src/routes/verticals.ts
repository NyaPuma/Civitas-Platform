import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  createAssociationRequestSchema,
  createCemeteryPlotRequestSchema,
  createCommerceListingRequestSchema,
  createCultureBookingRequestSchema,
  createCultureSpaceRequestSchema,
  createEducationEnrolmentRequestSchema,
  createEducationMealRequestSchema,
  createGrantApplicationRequestSchema,
  createHealthCampaignRequestSchema,
  createHousingApplicationRequestSchema,
  createHousingPropertyRequestSchema,
  createInvestorInterestRequestSchema,
  createLibraryBookRequestSchema,
  createPharmacyDutyRequestSchema,
  createSocialCaseRequestSchema,
  createStallLicenceRequestSchema,
  createTourismRouteRequestSchema,
} from "@civitas/contracts";
import {
  NotFoundError,
  RateLimitError,
  requirePrincipal,
  type QuotaBackend,
  type QuotaResult,
  type TokenVerifier,
} from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import {
  createAssociation,
  createCemeteryPlot,
  createCommerceListing,
  createCultureBooking,
  createCultureSpace,
  createEducationEnrolment,
  createEducationMeal,
  createGrantApplication,
  createHealthCampaign,
  createHousingApplication,
  createHousingProperty,
  createInvestorInterest,
  createLibraryBook,
  createLibraryLoan,
  createPharmacyDuty,
  createSocialCase,
  createStallLicence,
  createTourismRoute,
  getTourismRouteGpx,
  listAssociations,
  listAvailableHousing,
  listCommerceListings,
  listCultureSpaces,
  listEducationMeals,
  listHealthCampaigns,
  listHousingApplicationsOrdered,
  listInvestorInterests,
  listLibraryBooks,
  listPharmacyDuty,
  listSocialCases,
  listTourismRoutes,
  registerForCampaign,
  returnLibraryLoan,
  searchCemeteryPlots,
  transitionCultureBooking,
  transitionGrantApplication,
  transitionHousingApplication,
  transitionSocialCase,
  verifyStallLicence,
} from "../verticals.ts";

export interface VerticalsRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  fieldEncryptionKeyBase64: string;
  publicReportQuota: QuotaBackend;
  publicReportGlobalQuota: QuotaBackend;
  publicTrackQuota: QuotaBackend;
  publicTrackGlobalQuota: QuotaBackend;
}

const idParamsSchema = z.object({ id: z.string().uuid() });
const loanSchema = z.object({
  bookId: z.string().uuid(),
  borrowerName: z.string().trim().min(2).max(200),
  borrowerEmail: z.string().email().max(254),
});
const campaignRegistrationSchema = z.object({
  citizenName: z.string().trim().min(2).max(200),
  citizenEmail: z.string().email().max(254),
  notes: z.string().trim().max(2000).optional(),
});

export function registerVerticalsRoutes(
  app: FastifyInstance,
  deps: VerticalsRouteDeps,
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

  async function consumeReportQuota(
    request: { ip?: string; headers: Record<string, unknown> },
    tenantId: string,
  ): Promise<void> {
    let decision: QuotaResult;
    try {
      const forwarded = request.headers["x-forwarded-for"];
      const ip =
        typeof forwarded === "string" && forwarded
          ? forwarded.split(",")[0]!.trim()
          : (request.ip ?? "unknown");
      decision = await deps.publicReportQuota.consume(`${tenantId}:${ip}`);
      if (decision.allowed) {
        decision = await deps.publicReportGlobalQuota.consume(tenantId);
      }
    } catch {
      return;
    }
    if (!decision.allowed) throw new RateLimitError(decision.retryAfterSeconds);
  }

  // ─── Staff: social (restricted) ───

  app.get("/verticals/social-cases", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "protection:sensitive",
    );
    return reply.code(200).send({
      items: await listSocialCases(deps.pool, context, deps.fieldEncryptionKeyBase64),
    });
  });

  app.post("/verticals/social-cases/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "protection:sensitive",
    );
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Social case not found");
    const body = z
      .object({
        status: z.enum(["in_review", "approved", "rejected", "concluded"]),
        assignedUnit: z.string().trim().max(200).optional(),
      })
      .parse(request.body);
    return reply
      .code(200)
      .send(await transitionSocialCase(deps.pool, context, parsed.data.id, body));
  });

  app.post("/public/social-cases", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createSocialCaseRequestSchema.parse(request.body);
    await consumeReportQuota(request, tenantId);
    return reply.code(201).send(
      await createSocialCase(deps.pool, tenantId, body, deps.fieldEncryptionKeyBase64),
    );
  });

  // ─── Housing ───

  app.post("/verticals/housing/properties", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createHousingPropertyRequestSchema.parse(request.body);
    return reply.code(201).send(await createHousingProperty(deps.pool, context, body));
  });

  app.get("/verticals/housing/applications", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply
      .code(200)
      .send({ items: await listHousingApplicationsOrdered(deps.pool, context) });
  });

  app.post("/verticals/housing/applications/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Application not found");
    const body = z
      .object({
        status: z.enum(["waiting", "approved", "rejected", "housed"]),
        propertyId: z.string().uuid().optional(),
      })
      .parse(request.body);
    return reply
      .code(200)
      .send(await transitionHousingApplication(deps.pool, context, parsed.data.id, body));
  });

  app.get("/public/housing/properties", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listAvailableHousing(deps.pool, tenantId) });
  });

  app.post("/public/housing/applications", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createHousingApplicationRequestSchema.parse(request.body);
    await consumeReportQuota(request, tenantId);
    return reply
      .code(201)
      .send(await createHousingApplication(deps.pool, tenantId, body));
  });

  // ─── Education ───

  app.post("/verticals/education/meals", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createEducationMealRequestSchema.parse(request.body);
    return reply.code(201).send(await createEducationMeal(deps.pool, context, body));
  });

  app.post("/public/education/enrolments", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createEducationEnrolmentRequestSchema.parse(request.body);
    await consumeReportQuota(request, tenantId);
    return reply
      .code(201)
      .send(await createEducationEnrolment(deps.pool, tenantId, body));
  });

  app.get("/public/education/meals", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const query = (request.query ?? {}) as { from?: string; to?: string };
    return reply.code(200).send({
      items: await listEducationMeals(deps.pool, tenantId, query.from, query.to),
    });
  });

  // ─── Culture & library ───

  app.post("/verticals/culture/spaces", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createCultureSpaceRequestSchema.parse(request.body);
    return reply.code(201).send(await createCultureSpace(deps.pool, context, body));
  });

  app.post("/verticals/culture/bookings/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Booking not found");
    const body = z
      .object({ status: z.enum(["confirmed", "cancelled", "rejected"]) })
      .parse(request.body);
    return reply
      .code(200)
      .send(await transitionCultureBooking(deps.pool, context, parsed.data.id, body.status));
  });

  app.post("/verticals/library/books", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createLibraryBookRequestSchema.parse(request.body);
    return reply.code(201).send(await createLibraryBook(deps.pool, context, body));
  });

  app.post("/verticals/library/loans", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = loanSchema.parse(request.body);
    return reply.code(201).send(await createLibraryLoan(deps.pool, context, body));
  });

  app.post("/verticals/library/loans/:id/return", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Loan not found");
    return reply.code(200).send(await returnLibraryLoan(deps.pool, context, parsed.data.id));
  });

  app.get("/public/culture/spaces", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listCultureSpaces(deps.pool, tenantId) });
  });

  app.post("/public/culture/bookings", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createCultureBookingRequestSchema.parse(request.body);
    await consumeReportQuota(request, tenantId);
    return reply.code(201).send(await createCultureBooking(deps.pool, tenantId, body));
  });

  app.get("/public/library/books", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listLibraryBooks(deps.pool, tenantId) });
  });

  // ─── Associations ───

  app.post("/verticals/associations", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createAssociationRequestSchema.parse(request.body);
    return reply.code(201).send(await createAssociation(deps.pool, context, body));
  });

  app.post("/verticals/association-grants/:id/transition", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Grant application not found");
    const body = z
      .object({
        status: z.enum(["in_review", "approved", "rejected", "accounted"]),
        accountabilityNote: z.string().trim().max(2000).optional(),
      })
      .parse(request.body);
    return reply
      .code(200)
      .send(await transitionGrantApplication(deps.pool, context, parsed.data.id, body));
  });

  app.get("/public/associations", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listAssociations(deps.pool, tenantId) });
  });

  app.post("/public/association-grants", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const body = createGrantApplicationRequestSchema.parse(request.body);
    await consumeReportQuota(request, tenantId);
    return reply.code(201).send(await createGrantApplication(deps.pool, tenantId, body));
  });

  // ─── Health ───

  app.post("/verticals/health/pharmacy-duty", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createPharmacyDutyRequestSchema.parse(request.body);
    return reply.code(201).send(await createPharmacyDuty(deps.pool, context, body));
  });

  app.post("/verticals/health/campaigns", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createHealthCampaignRequestSchema.parse(request.body);
    return reply.code(201).send(await createHealthCampaign(deps.pool, context, body));
  });

  app.get("/public/health/pharmacy-duty", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const query = (request.query ?? {}) as { date?: string };
    return reply.code(200).send({
      items: await listPharmacyDuty(deps.pool, tenantId, query.date),
    });
  });

  app.get("/public/health/campaigns", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listHealthCampaigns(deps.pool, tenantId) });
  });

  app.post("/public/health/campaigns/:id/register", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Campaign not found");
    const body = campaignRegistrationSchema.parse(request.body);
    await consumeReportQuota(request, tenantId);
    return reply
      .code(201)
      .send(
        await registerForCampaign(deps.pool, tenantId, {
          campaignId: parsed.data.id,
          ...body,
        }),
      );
  });

  // ─── Tourism ───

  app.post("/verticals/tourism/routes", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createTourismRouteRequestSchema.parse(request.body);
    return reply.code(201).send(await createTourismRoute(deps.pool, context, body));
  });

  app.get("/public/tourism/routes", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listTourismRoutes(deps.pool, tenantId) });
  });

  app.get("/public/tourism/routes/:id/gpx", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Tourism route not found");
    const route = await getTourismRouteGpx(deps.pool, tenantId, parsed.data.id);
    return reply
      .code(200)
      .headers({
        "content-disposition": `attachment; filename="${route.title.replace(/[^a-zA-Z0-9-_]+/g, "-")}.gpx"`,
        "content-type": "application/gpx+xml; charset=utf-8",
      })
      .send(route.gpxText);
  });

  // ─── Commerce ───

  app.post("/verticals/commerce/listings", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createCommerceListingRequestSchema.parse(request.body);
    return reply.code(201).send(await createCommerceListing(deps.pool, context, body));
  });

  app.post("/verticals/commerce/stall-licences", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createStallLicenceRequestSchema.parse(request.body);
    return reply.code(201).send(await createStallLicence(deps.pool, context, body));
  });

  app.get("/public/commerce/listings", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items: await listCommerceListings(deps.pool, tenantId) });
  });

  app.get("/public/commerce/stall-licences/:code", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const codeParam = (request.params as { code: string }).code;
    // Licences are only verified while valid; status is reported as stored.
    const licence = await verifyStallLicence(deps.pool, tenantId, codeParam);
    return reply.code(200).send(licence);
  });

  // ─── Investors (staff only) ───

  app.post("/verticals/investors", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createInvestorInterestRequestSchema.parse(request.body);
    return reply.code(201).send(await createInvestorInterest(deps.pool, context, body));
  });

  app.get("/verticals/investors", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:read");
    return reply.code(200).send({ items: await listInvestorInterests(deps.pool, context) });
  });

  // ─── Cemeteries ───

  app.post("/verticals/cemeteries/plots", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "incidents:write");
    const body = createCemeteryPlotRequestSchema.parse(request.body);
    return reply.code(201).send(await createCemeteryPlot(deps.pool, context, body));
  });

  app.get("/public/cemeteries/search", async (request, reply) => {
    const tenantId = await resolveTenantId(request);
    const query = (request.query ?? {}) as { q?: string };
    const q = (query.q ?? "").trim();
    if (!q) return reply.code(200).send({ items: [] });
    return reply.code(200).send({
      items: await searchCemeteryPlots(deps.pool, tenantId, q),
    });
  });
}
