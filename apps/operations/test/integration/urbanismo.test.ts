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

describe.skipIf(!integrationEnabled)("urban licensing and enforcement", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let adminToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp({
      resolveTenant: async (host) =>
        host === "alpha.test"
          ? { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" }
          : host === "beta.test"
            ? { tenantId: "33333333-3333-4333-8333-333333333333", status: "active", slug: "beta", name: "Beta" }
            : null,
    });
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
    alpha = newTenantFixture();
    adminToken = await tokenFor(test.keys, alpha, [...permissionsForRole("tenant_admin")]);
  });

  const auth = () => ({ authorization: `Bearer ${adminToken}` });
  const host = (h: string) => ({ host: h });

  it("processes a licence from submission to approval with fee and inspection", async () => {
    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/urban-licences",
      headers: host("alpha.test"),
      payload: {
        applicantName: "Construtora Lda",
        applicantEmail: "works@construtora.test",
        kind: "licence",
        worksDescription: "Build a two-storey house",
        address: "Rua das Obras 12",
        parish: "Centro",
        estimatedCostCents: 15000000,
      },
    });
    expect(submitted.statusCode).toBe(201);
    const licence = submitted.json() as { id: string; code: string };
    expect(licence.code).toMatch(/^URB-/);

    const approved = await test.built.app.inject({
      method: "POST",
      url: `/urbanismo/licences/${licence.id}/transition`,
      headers: auth(),
      payload: {
        status: "approved",
        decisionNote: "Approved with conditions",
        feeCents: 25000,
      },
    });
    expect(approved.statusCode).toBe(200);

    const inspection = await test.built.app.inject({
      method: "POST",
      url: "/urbanismo/inspections",
      headers: auth(),
      payload: {
        licenceId: licence.id,
        scheduledOn: "2027-02-01",
        kind: "preliminary",
      },
    });
    expect(inspection.statusCode).toBe(201);
    const inspectionId = (inspection.json() as { id: string }).id;

    const result = await test.built.app.inject({
      method: "POST",
      url: `/urbanismo/inspections/${inspectionId}/result`,
      headers: auth(),
      payload: { result: "ok" },
    });
    expect(result.statusCode).toBe(200);

    const status = await test.built.app.inject({
      method: "POST",
      url: "/public/urban-licences/status",
      headers: host("alpha.test"),
      payload: { code: licence.code, email: "works@construtora.test" },
    });
    expect(status.statusCode).toBe(200);
    const body = status.json() as {
      status: string;
      paymentReference: string | null;
      inspections: { result: string }[];
    };
    expect(body.status).toBe("approved");
    expect(body.paymentReference).toMatch(/^\d{9}$/);
    expect(body.inspections[0]?.result).toBe("ok");

    const foreign = await test.built.app.inject({
      method: "POST",
      url: "/public/urban-licences/status",
      headers: host("beta.test"),
      payload: { code: licence.code, email: "works@construtora.test" },
    });
    expect(foreign.statusCode).toBe(404);
  });

  it("records enforcement reports with geolocation and legal follow-up", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/urbanismo/enforcement",
      headers: auth(),
      payload: {
        title: "Illegal occupation of public space",
        description: "Scaffold without licence on the sidewalk",
        address: "Rua X 4",
        parish: "Centro",
        lon: -8.6,
        lat: 41.2,
        offenderName: "Construtora Lda",
        fineCents: 50000,
      },
    });
    expect(created.statusCode).toBe(201);
    const report = created.json() as { id: string; code: string; status: string };
    expect(report.code).toMatch(/^FIS-/);
    expect(report.status).toBe("open");

    const decided = await test.built.app.inject({
      method: "POST",
      url: `/urbanismo/enforcement/${report.id}/transition`,
      headers: auth(),
      payload: { status: "decided" },
    });
    expect(decided.statusCode).toBe(200);
    expect((decided.json() as { status: string }).status).toBe("decided");

    const list = await test.built.app.inject({
      method: "GET",
      url: "/urbanismo/enforcement",
      headers: auth(),
    });
    expect((list.json() as { items: { code: string }[] }).items.map((i) => i.code)).toEqual([
      report.code,
    ]);
  });
});
