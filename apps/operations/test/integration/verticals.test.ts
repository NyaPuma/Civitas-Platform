import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { permissionsForRole } from "@civitas/contracts";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  resetOperationsTestDatabase,
  tokenFor,
  type OperationsTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("domain 8 vertical registries", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let adminToken: string;
  let operatorToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp({
      resolveTenant: async (host) => {
        if (host === "alpha.test") {
          return { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" };
        }
        if (host === "beta.test") {
          return { tenantId: beta.tenantId, status: "active", slug: "beta", name: "Beta" };
        }
        return null;
      },
    });
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
    alpha = newTenantFixture();
    beta = newTenantFixture();
    adminToken = await tokenFor(test.keys, alpha, [...permissionsForRole("tenant_admin")]);
    operatorToken = await tokenFor(
      test.keys,
      alpha,
      [...permissionsForRole("operator")],
      "operator",
    );
  });

  const auth = () => ({ authorization: `Bearer ${adminToken}` });
  const host = (h: string) => ({ host: h });
  const today = new Date().toISOString().slice(0, 10);

  it("keeps social cases encrypted and restricted to sensitive staff", async () => {
    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/social-cases",
      headers: host("alpha.test"),
      payload: {
        beneficiaryName: "Ana Silva",
        contactEmail: "ana@example.test",
        householdSize: 3,
        parish: "Centro",
        benefitType: "food basket",
        description: "Lost income after factory closure; needs urgent support.",
      },
    });
    expect(submitted.statusCode).toBe(201);
    const created = submitted.json() as { id: string; code: string };
    expect(created.code).toMatch(/^SOC-/);

    const denied = await test.built.app.inject({
      method: "GET",
      url: "/verticals/social-cases",
      headers: { authorization: `Bearer ${operatorToken}` },
    });
    expect(denied.statusCode).toBe(403);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/verticals/social-cases",
      headers: auth(),
    });
    expect(list.statusCode).toBe(200);
    const items = (list.json() as { items: { description: string }[] }).items;
    expect(items[0]?.description).toContain("factory closure");

    const transition = await test.built.app.inject({
      method: "POST",
      url: `/verticals/social-cases/${created.id}/transition`,
      headers: auth(),
      payload: { status: "approved", assignedUnit: "Social services" },
    });
    expect(transition.statusCode).toBe(200);
  });

  it("orders housing applications by income and lists available homes", async () => {
    const property = await test.built.app.inject({
      method: "POST",
      url: "/verticals/housing/properties",
      headers: auth(),
      payload: {
        reference: "F-1",
        typology: "T2",
        parish: "Centro",
        address: "Rua das Flores 10",
        monthlyRentCents: 45000,
      },
    });
    expect(property.statusCode).toBe(201);

    for (const [name, income] of [
      ["High Income", 200000],
      ["Low Income", 50000],
    ] as const) {
      const application = await test.built.app.inject({
        method: "POST",
        url: "/public/housing/applications",
        headers: host("alpha.test"),
        payload: {
          applicantName: name,
          email: `${name.split(" ")[0]!.toLowerCase()}@example.test`,
          householdSize: 2,
          monthlyIncomeCents: income,
          desiredTypology: "T2",
        },
      });
      expect(application.statusCode).toBe(201);
    }

    const ordered = await test.built.app.inject({
      method: "GET",
      url: "/verticals/housing/applications",
      headers: auth(),
    });
    const items = (ordered.json() as { items: { applicantName: string }[] }).items;
    expect(items.map((i) => i.applicantName)).toEqual(["Low Income", "High Income"]);

    const available = await test.built.app.inject({
      method: "GET",
      url: "/public/housing/properties",
      headers: host("alpha.test"),
    });
    expect(
      (available.json() as { items: { reference: string }[] }).items.map((i) => i.reference),
    ).toEqual(["F-1"]);

    const betaAvailable = await test.built.app.inject({
      method: "GET",
      url: "/public/housing/properties",
      headers: host("beta.test"),
    });
    expect((betaAvailable.json() as { items: unknown[] }).items).toEqual([]);
  });

  it("registers education enrolments and publishes meals", async () => {
    const enrolment = await test.built.app.inject({
      method: "POST",
      url: "/public/education/enrolments",
      headers: host("alpha.test"),
      payload: {
        childName: "Tomás",
        guardianName: "Ana",
        guardianEmail: "ana@example.test",
        school: "EB1 Centro",
        level: "1st cycle",
        mealPlan: true,
        transport: true,
        allergies: "peanuts",
      },
    });
    expect(enrolment.statusCode).toBe(201);
    expect((enrolment.json() as { code: string }).code).toMatch(/^EDU-/);

    const meal = await test.built.app.inject({
      method: "POST",
      url: "/verticals/education/meals",
      headers: auth(),
      payload: {
        school: "EB1 Centro",
        mealDate: today,
        menuText: "Rice, fish and salad",
        allergenNotes: "Contains fish",
      },
    });
    expect(meal.statusCode).toBe(201);

    const meals = await test.built.app.inject({
      method: "GET",
      url: "/public/education/meals",
      headers: host("alpha.test"),
    });
    expect(
      (meals.json() as { items: { menuText: string }[] }).items.map((m) => m.menuText),
    ).toEqual(["Rice, fish and salad"]);
  });

  it("books culture spaces without overlaps and lends library books", async () => {
    const space = await test.built.app.inject({
      method: "POST",
      url: "/verticals/culture/spaces",
      headers: auth(),
      payload: { name: "Theatre", kind: "theatre", capacity: 200, location: "Main square" },
    });
    const spaceId = (space.json() as { id: string }).id;
    const startsAt = new Date(Date.now() + 86400000).toISOString();
    const endsAt = new Date(Date.now() + 90000000).toISOString();

    const booking = await test.built.app.inject({
      method: "POST",
      url: "/public/culture/bookings",
      headers: host("alpha.test"),
      payload: {
        spaceId,
        citizenName: "Bruno",
        citizenEmail: "bruno@example.test",
        startsAt,
        endsAt,
        purpose: "Community concert",
      },
    });
    expect(booking.statusCode).toBe(201);

    const exclusive = await test.built.app.inject({
      method: "POST",
      url: "/public/culture/bookings",
      headers: host("alpha.test"),
      payload: {
        spaceId,
        citizenName: "Carla",
        citizenEmail: "carla@example.test",
        startsAt,
        endsAt,
        purpose: "Overlap attempt",
      },
    });
    expect(exclusive.statusCode).toBe(409);

    const book = await test.built.app.inject({
      method: "POST",
      url: "/verticals/library/books",
      headers: auth(),
      payload: { title: "Dune", author: "Frank Herbert", copies: 1 },
    });
    const bookId = (book.json() as { id: string }).id;

    const loan = await test.built.app.inject({
      method: "POST",
      url: "/verticals/library/loans",
      headers: auth(),
      payload: { bookId, borrowerName: "Ana", borrowerEmail: "ana@example.test" },
    });
    expect(loan.statusCode).toBe(201);
    const loanId = (loan.json() as { id: string }).id;

    const secondLoan = await test.built.app.inject({
      method: "POST",
      url: "/verticals/library/loans",
      headers: auth(),
      payload: { bookId, borrowerName: "Rui", borrowerEmail: "rui@example.test" },
    });
    expect(secondLoan.statusCode).toBe(409);

    const returned = await test.built.app.inject({
      method: "POST",
      url: `/verticals/library/loans/${loanId}/return`,
      headers: auth(),
    });
    expect(returned.statusCode).toBe(200);
  });

  it("publishes associations, grants, health duty and campaigns", async () => {
    const association = await test.built.app.inject({
      method: "POST",
      url: "/verticals/associations",
      headers: auth(),
      payload: {
        name: "Choir Amigos",
        kind: "culture",
        parish: "Centro",
        contactEmail: "choir@example.test",
        description: "Community choir",
      },
    });
    expect(association.statusCode).toBe(201);

    const grant = await test.built.app.inject({
      method: "POST",
      url: "/public/association-grants",
      headers: host("alpha.test"),
      payload: {
        associationName: "Choir Amigos",
        applicantName: "Ana",
        applicantEmail: "ana@example.test",
        purpose: "New instruments",
        amountCents: 250000,
      },
    });
    expect(grant.statusCode).toBe(201);
    expect((grant.json() as { code: string }).code).toMatch(/^SUB-/);

    const duty = await test.built.app.inject({
      method: "POST",
      url: "/verticals/health/pharmacy-duty",
      headers: auth(),
      payload: {
        pharmacyName: "Farmácia Central",
        address: "Main street 1",
        parish: "Centro",
        dutyDate: today,
      },
    });
    expect(duty.statusCode).toBe(201);

    const dutyList = await test.built.app.inject({
      method: "GET",
      url: `/public/health/pharmacy-duty?date=${today}`,
      headers: host("alpha.test"),
    });
    expect(
      (dutyList.json() as { items: { pharmacyName: string }[] }).items.map(
        (i) => i.pharmacyName,
      ),
    ).toEqual(["Farmácia Central"]);

    const campaign = await test.built.app.inject({
      method: "POST",
      url: "/verticals/health/campaigns",
      headers: auth(),
      payload: {
        title: "Flu vaccination",
        description: "Free flu shots",
        location: "Health centre",
        startsAt: new Date(Date.now() + 86400000).toISOString(),
        endsAt: new Date(Date.now() + 172800000).toISOString(),
      },
    });
    expect(campaign.statusCode).toBe(201);
    const campaignId = (campaign.json() as { id: string }).id;

    const registration = await test.built.app.inject({
      method: "POST",
      url: `/public/health/campaigns/${campaignId}/register`,
      headers: host("alpha.test"),
      payload: { citizenName: "Ana", citizenEmail: "ana@example.test" },
    });
    expect(registration.statusCode).toBe(201);
  });

  it("serves tourism GPX, commerce, stall licences, investors and cemeteries", async () => {
    const route = await test.built.app.inject({
      method: "POST",
      url: "/verticals/tourism/routes",
      headers: auth(),
      payload: {
        title: "River trail",
        description: "Along the river",
        parish: "Riverside",
        distanceMetres: 5200,
        durationMinutes: 90,
        gpxText: '<?xml version="1.0"?><gpx></gpx>',
      },
    });
    expect(route.statusCode).toBe(201);
    const routeId = (route.json() as { id: string }).id;

    const gpx = await test.built.app.inject({
      method: "GET",
      url: `/public/tourism/routes/${routeId}/gpx`,
      headers: host("alpha.test"),
    });
    expect(gpx.statusCode).toBe(200);
    expect(gpx.headers["content-type"]).toContain("gpx");
    expect(gpx.body).toContain("<gpx>"); 

    const listing = await test.built.app.inject({
      method: "POST",
      url: "/verticals/commerce/listings",
      headers: auth(),
      payload: {
        address: "Shop street 5",
        zone: "Old town",
        areaSquareMetres: 80,
        rentCents: 60000,
      },
    });
    expect(listing.statusCode).toBe(201);

    const shops = await test.built.app.inject({
      method: "GET",
      url: "/public/commerce/listings",
      headers: host("alpha.test"),
    });
    expect((shops.json() as { items: unknown[] }).items).toHaveLength(1);

    const licence = await test.built.app.inject({
      method: "POST",
      url: "/verticals/commerce/stall-licences",
      headers: auth(),
      payload: {
        holderName: "Maria Feira",
        marketZone: "Weekly market",
        stallNumber: "12",
        startsOn: today,
        endsOn: today,
      },
    });
    expect(licence.statusCode).toBe(201);
    const licenceCode = (licence.json() as { code: string }).code;
    expect(licenceCode).toMatch(/^LIC-/);

    const verified = await test.built.app.inject({
      method: "GET",
      url: `/public/commerce/stall-licences/${licenceCode}`,
      headers: host("alpha.test"),
    });
    expect(verified.statusCode).toBe(200);
    expect((verified.json() as { holderName: string }).holderName).toBe("Maria Feira");

    const investor = await test.built.app.inject({
      method: "POST",
      url: "/verticals/investors",
      headers: auth(),
      payload: {
        companyName: "Acme Lda",
        contactName: "Ana",
        contactEmail: "ana@acme.test",
        sector: "logistics",
      },
    });
    expect(investor.statusCode).toBe(201);

    const plot = await test.built.app.inject({
      method: "POST",
      url: "/verticals/cemeteries/plots",
      headers: auth(),
      payload: {
        plotRef: "Q3-12",
        zone: "North",
        kind: "grave",
        deceasedName: "José Silva",
        holderName: "Ana Silva",
      },
    });
    expect(plot.statusCode).toBe(201);

    const search = await test.built.app.inject({
      method: "GET",
      url: "/public/cemeteries/search?q=Silva",
      headers: host("alpha.test"),
    });
    expect(
      (search.json() as { items: { plotRef: string }[] }).items.map((i) => i.plotRef),
    ).toEqual(["Q3-12"]);

    const betaSearch = await test.built.app.inject({
      method: "GET",
      url: "/public/cemeteries/search?q=Silva",
      headers: host("beta.test"),
    });
    expect((betaSearch.json() as { items: unknown[] }).items).toEqual([]);
  });
});
