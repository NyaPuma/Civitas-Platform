import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { permissionsForRole } from "@civitas/contracts";
import { suggestTriageUnit } from "../../src/backoffice.ts";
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

describe.skipIf(!integrationEnabled)("ai governance and federation gate", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let adminToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp();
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

  it("routes triage suggestions by municipal rules", () => {
    expect(suggestTriageUnit("Buraco enorme na via").unit).toBe("Vias e mobilidade");
    expect(suggestTriageUnit("Fuga de água na rua").unit).toBe("Águas e saneamento");
    expect(suggestTriageUnit("Assunto qualquer").unit).toBe("Atendimento geral");
  });

  it("registers AI systems and audits human decisions on suggestions", async () => {
    const system = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/ai/systems",
      headers: auth(),
      payload: {
        name: "Triage assistant v1",
        purpose: "Suggest organizational unit for citizen reports",
        riskLevel: "low",
        humanReviewRequired: true,
        ownerName: "Innovation office",
      },
    });
    expect(system.statusCode).toBe(201);

    const systems = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/ai/systems",
      headers: auth(),
    });
    expect((systems.json() as { items: { name: string }[] }).items.map((i) => i.name)).toEqual([
      "Triage assistant v1",
    ]);

    const subjectId = randomUUID();
    const suggestion = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/ai/triage/suggest",
      headers: auth(),
      payload: {
        subjectType: "incident",
        subjectId,
        text: "Lâmpada fundida na praça",
      },
    });
    expect(suggestion.statusCode).toBe(201);
    const body = suggestion.json() as { id: string; suggestedUnit: string };
    expect(body.suggestedUnit).toBe("Iluminação pública");

    const decided = await test.built.app.inject({
      method: "POST",
      url: `/backoffice/ai/triage/${body.id}/decide`,
      headers: auth(),
      payload: { decision: "accepted" },
    });
    expect(decided.statusCode).toBe(200);

    const twice = await test.built.app.inject({
      method: "POST",
      url: `/backoffice/ai/triage/${body.id}/decide`,
      headers: auth(),
      payload: { decision: "rejected" },
    });
    expect(twice.statusCode).toBe(404);
  });

  it("fails closed on federation reads without an agreement", async () => {
    const grantor = randomUUID();
    const response = await test.built.app.inject({
      method: "GET",
      url: `/federation/resources?tenantId=${grantor}`,
      headers: auth(),
    });
    // Identity is unreachable in this harness (127.0.0.1:1) => fail closed.
    expect(response.statusCode).toBe(404);
  });
});
