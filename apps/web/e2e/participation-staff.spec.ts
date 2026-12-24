/**
 * The staff evaluation board against the real local stack. An administrator
 * opens a cycle, two anonymous proposals arrive, and the board assesses,
 * approves and publishes them. Only the proposal whose public text was
 * revised shows the "revised" marker on the citizen page.
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { login } from "./auth";

const HOST = "http://riverton.localhost:3000";
const SERVICE = process.env.PARTICIPATION_URL ?? "http://127.0.0.1:4008";

const cycleWindow = {
  year: 2027,
  budgetCents: 10_000_000,
  minProposalCents: 100_000,
  maxProposalCents: 500_000,
  submissionOpensAt: "2027-01-01T00:00:00.000Z",
  submissionClosesAt: "2027-02-01T00:00:00.000Z",
  reviewClosesAt: "2027-02-15T00:00:00.000Z",
  votingOpensAt: "2027-03-01T00:00:00.000Z",
  votingClosesAt: "2027-03-31T00:00:00.000Z",
};

async function accessToken(page: Page): Promise<string> {
  const token = (await page.context().cookies()).find(
    (cookie) => cookie.name === "civitas_access",
  )?.value;
  expect(token).toBeTruthy();
  return token!;
}

/** Creates a cycle and opens it for proposals. */
async function openCycle(
  request: APIRequestContext,
  token: string,
  name: string,
): Promise<string> {
  const created = await request.post(`${SERVICE}/participation/cycles`, {
    headers: { authorization: `Bearer ${token}` },
    data: { name, description: "Orçamento participativo", ...cycleWindow },
  });
  expect(created.status()).toBe(201);
  const cycle = (await created.json()) as { id: string; version: number };
  const transition = await request.post(
    `${SERVICE}/participation/cycles/${cycle.id}/transition`,
    {
      headers: { authorization: `Bearer ${token}` },
      data: { action: "publish", expectedVersion: cycle.version },
    },
  );
  expect(transition.status()).toBe(200);
  return cycle.id;
}

/** Anonymous citizen submission through the public path (host-resolved). */
async function submitProposal(
  request: APIRequestContext,
  cycleId: string,
  title: string,
  geometry?: { lon: number; lat: number },
): Promise<string> {
  const response = await request.post(`${SERVICE}/public/proposals`, {
    headers: { host: "riverton.localhost" },
    data: {
      cycleId,
      title,
      description:
        "Plant native trees along the riverside avenue so the walkway has shade in summer.",
      category: "environment",
      ...(geometry ? { geometry } : {}),
    },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { reference: string }).reference;
}

async function proposalIdByReference(
  request: APIRequestContext,
  token: string,
  reference: string,
): Promise<string> {
  const response = await request.get(`${SERVICE}/participation/proposals`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    items: Array<{ id: string; reference: string }>;
  };
  const proposal = body.items.find((item) => item.reference === reference);
  expect(proposal, reference).toBeTruthy();
  return proposal!.id;
}

test("staff assesses, approves and publishes a proposal, marking only revised text", async ({
  page,
  request,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const token = await accessToken(page);
  const stamp = Date.now();
  const cycleId = await openCycle(request, token, `OP Revisão ${stamp}`);

  const plainTitle = `Banco de jardim na praça ${stamp}`;
  const revisedTitle = `Sombra na avenida ${stamp}`;
  const plainReference = await submitProposal(request, cycleId, plainTitle);
  const revisedReference = await submitProposal(request, cycleId, revisedTitle, {
    lon: -8.61,
    lat: 41.15,
  });

  await page.goto(`${HOST}/participation/review`);
  await expect(
    page.getByRole("heading", { name: "Proposal review board" }),
  ).toBeVisible();

  // --- First proposal: assess, approve, publish, no revision. ---
  await page.getByRole("button", { name: plainReference }).click();
  const panel = page.getByRole("region", { name: plainReference });
  await expect(panel).toBeVisible();
  const assessment = panel.getByRole("form", { name: "Technical assessment" });
  await assessment
    .getByLabel("Internal notes (never public)")
    .fill("Feasible with the parks team");
  await assessment
    .getByRole("button", { name: "Record assessment" })
    .click();
  await expect(
    panel.getByRole("heading", { name: "Assessment history" }),
  ).toBeVisible();

  const status = panel.getByRole("region", { name: "Status" });
  await status.getByLabel("Reason").fill("Technically sound");
  await status.getByRole("button", { name: "Under review" }).click();
  await status.getByRole("button", { name: "Approved" }).click();
  await status.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(
    status.getByRole("button", { name: "Publish", exact: true }),
  ).toHaveCount(0);

  // --- Second proposal: revise the public text before publishing. ---
  await page.getByRole("button", { name: revisedReference }).click();
  const secondPanel = page.getByRole("region", { name: revisedReference });
  await expect(secondPanel).toBeVisible();
  const revision = secondPanel.getByRole("form", {
    name: "Revise public text",
  });
  await revision
    .getByLabel("Title", { exact: true })
    .fill(`${revisedTitle} (revised)`);
  await revision
    .getByLabel("Reason", { exact: true })
    .fill("Clarified the location after the technical visit");
  await revision.getByRole("button", { name: "Save revision" }).click();
  await expect(
    secondPanel.getByRole("heading", { name: "Revision history" }),
  ).toBeVisible();

  const secondStatus = secondPanel.getByRole("region", { name: "Status" });
  await secondStatus.getByLabel("Reason").fill("Technically sound");
  await secondStatus.getByRole("button", { name: "Under review" }).click();
  await secondStatus.getByRole("button", { name: "Approved" }).click();
  await secondStatus
    .getByRole("button", { name: "Publish", exact: true })
    .click();

  // --- Citizen view: both are public, only the revised one is marked. ---
  const plainId = await proposalIdByReference(request, token, plainReference);
  const revisedId = await proposalIdByReference(request, token, revisedReference);
  await page.goto(`${HOST}/proposals/${plainId}`);
  await expect(page.getByRole("heading", { name: plainTitle })).toBeVisible();
  await expect(page.getByText("Revised by the municipality")).toHaveCount(0);

  // The public projection is exactly the documented shape: no internal notes,
  // assessor identity, revision reason or staff bookkeeping crosses over.
  const plainPublic = await request.get(
    `${SERVICE}/public/proposals/${plainId}`,
    { headers: { host: "riverton.localhost" } },
  );
  expect(plainPublic.status()).toBe(200);
  const plainBody = (await plainPublic.json()) as Record<string, unknown>;
  expect(Object.keys(plainBody).sort()).toEqual([
    "category",
    "cycleId",
    "description",
    "estimatedCostCents",
    "geometry",
    "id",
    "reference",
    "revised",
    "status",
    "submittedAt",
    "title",
  ]);
  const plainStaff = await request.get(
    `${SERVICE}/participation/proposals/${plainId}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  expect(plainStaff.status()).toBe(200);
  const assessorId = (
    (await plainStaff.json()) as { assessments: Array<{ assessorId: string }> }
  ).assessments[0]?.assessorId;
  expect(assessorId).toBeTruthy();

  // Anonymous visitors receive neither internal notes nor the assessor identity.
  await page.context().clearCookies();
  await page.goto(`${HOST}/proposals/${plainId}`);
  const plainHtml = await page.content();
  expect(plainHtml).not.toContain("Feasible with the parks team");
  expect(plainHtml).not.toContain(assessorId!);

  // The published proposal is listed on the cycle page and its map point
  // renders the map link.
  await page.goto(`${HOST}/participation/${cycleId}`);
  await page
    .getByRole("link", { name: `${revisedTitle} (revised)` })
    .click();
  await expect(
    page.getByRole("heading", { name: `${revisedTitle} (revised)` }),
  ).toBeVisible();
  await expect(page.getByText("Revised by the municipality")).toBeVisible();
  await expect(page.getByRole("link", { name: "View on map" })).toHaveAttribute(
    "href",
    "/",
  );
  expect(await page.content()).not.toContain(
    "Clarified the location after the technical visit",
  );

  // Right-to-left (ar-AE) keeps the public proposal readable without overflow.
  await page.context().addCookies([
    { name: "civitas_locale", value: "ar-AE", url: HOST },
  ]);
  await page.goto(`${HOST}/proposals/${revisedId}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const rtlOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(rtlOverflow).toBeLessThanOrEqual(1);

  // Phone width keeps the board usable without horizontal overflow.
  await page.context().clearCookies();
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${HOST}/participation/review`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

/**
 * The management entries on the public participation page follow the real
 * permissions of the signed-in member. The entries are a convenience only:
 * every board keeps its own server-side gate.
 */
test("management entries follow the member's permissions, never the visitor's", async ({
  page,
}) => {
  const staffEntries = () =>
    page.getByRole("region", { name: "Municipal administration" });

  // Anonymous visitors read the public page and see no management entry.
  await page.goto(`${HOST}/participation`);
  await expect(
    page.getByRole("heading", { name: "Participatory budgeting" }),
  ).toBeVisible();
  await expect(staffEntries()).toHaveCount(0);

  // Tenant administrator: the three management boards.
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto(`${HOST}/participation`);
  await expect(
    staffEntries().getByRole("link", { name: "Manage assemblies" }),
  ).toHaveAttribute("href", "/assemblies/manage");
  await expect(
    staffEntries().getByRole("link", { name: "Proposal review board" }),
  ).toHaveAttribute("href", "/participation/review");
  await expect(
    staffEntries().getByRole("link", { name: "Budget results" }),
  ).toHaveAttribute("href", "/participation/results");

  // Operator: the review board only.
  await page.context().clearCookies();
  await login(page, "ops@riverton.test", "riverton.localhost");
  await page.goto(`${HOST}/participation`);
  await expect(
    staffEntries().getByRole("link", { name: "Proposal review board" }),
  ).toBeVisible();
  await expect(
    staffEntries().getByRole("link", { name: "Manage assemblies" }),
  ).toHaveCount(0);
  await expect(
    staffEntries().getByRole("link", { name: "Budget results" }),
  ).toHaveCount(0);

  // Viewer: no management entry, but the public pages still open.
  await page.context().clearCookies();
  await login(page, "viewer@riverton.test", "riverton.localhost");
  await page.goto(`${HOST}/participation`);
  await expect(
    page.getByRole("heading", { name: "Participatory budgeting" }),
  ).toBeVisible();
  await expect(staffEntries()).toHaveCount(0);
  await page.goto(`${HOST}/assemblies`);
  await expect(
    page.getByRole("heading", { name: "Municipal assemblies" }),
  ).toBeVisible();

  // Phone width keeps the entries usable without horizontal overflow.
  await page.context().clearCookies();
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${HOST}/participation`);
  await expect(
    staffEntries().getByRole("link", { name: "Budget results" }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

/** Moves one proposal to the next official status with its current version. */
async function moveProposal(
  request: APIRequestContext,
  token: string,
  id: string,
  status: "under_review" | "approved",
): Promise<void> {
  const detail = await request.get(
    `${SERVICE}/participation/proposals/${id}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  expect(detail.status()).toBe(200);
  const { version } = (await detail.json()) as { version: number };
  const response = await request.post(
    `${SERVICE}/participation/proposals/${id}/status`,
    {
      headers: { authorization: `Bearer ${token}` },
      data: {
        status,
        reason: "End-to-end isolation check",
        expectedVersion: version,
      },
    },
  );
  expect(response.status()).toBe(200);
}

/**
 * The permission gate is the service, not the navigation: an operator may
 * triage proposals but cannot edit, allocate or publish, and a URL does not
 * change that.
 */
test("staff without management permissions cannot manage or publish", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  await login(page, "admin@riverton.test", "riverton.localhost");
  const adminToken = await accessToken(page);
  const cycleId = await openCycle(
    request,
    adminToken,
    `OP Permissões ${stamp}`,
  );
  const reference = await submitProposal(
    request,
    cycleId,
    `Proposta de permissões ${stamp}`,
  );
  const proposalId = await proposalIdByReference(
    request,
    adminToken,
    reference,
  );

  await page.context().clearCookies();
  await login(page, "ops@riverton.test", "riverton.localhost");
  const operatorToken = await accessToken(page);

  // The review board opens for triage, without the management controls.
  await page.goto(`${HOST}/participation/review`);
  await page.getByRole("button", { name: reference }).click();
  const panel = page.getByRole("region", { name: reference });
  await expect(
    panel.getByRole("form", { name: "Technical assessment" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("form", { name: "Revise public text" }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Publish", exact: true }),
  ).toHaveCount(0);

  // The allocation board refuses the operator entirely.
  await page.goto(`${HOST}/participation/results`);
  await expect(page.getByText(/do not have permission/i)).toBeVisible();

  // The same attempts by API are denied, never silently allowed.
  const edit = await request.patch(
    `${SERVICE}/participation/proposals/${proposalId}`,
    {
      headers: { authorization: `Bearer ${operatorToken}` },
      data: {
        title: `Título alterado ${stamp}`,
        reason: "Unauthorized edit",
        expectedVersion: 1,
      },
    },
  );
  expect(edit.status()).toBe(403);
  const publish = await request.post(
    `${SERVICE}/participation/proposals/${proposalId}/publish`,
    { headers: { authorization: `Bearer ${operatorToken}` } },
  );
  expect(publish.status()).toBe(403);
});

/**
 * Tenant isolation across the whole path: a published proposal of one
 * municipality stays invisible to another municipality's administrator, on
 * the staff API and on the public site, by id.
 */
test("another municipality's staff cannot reach a proposal by URL", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  await login(page, "admin@riverton.test", "riverton.localhost");
  const rivertonToken = await accessToken(page);
  const cycleId = await openCycle(
    request,
    rivertonToken,
    `OP Isolamento ${stamp}`,
  );
  const title = `Proposta isolada ${stamp}`;
  const reference = await submitProposal(request, cycleId, title);
  const proposalId = await proposalIdByReference(
    request,
    rivertonToken,
    reference,
  );
  await moveProposal(request, rivertonToken, proposalId, "under_review");
  await moveProposal(request, rivertonToken, proposalId, "approved");
  const published = await request.post(
    `${SERVICE}/participation/proposals/${proposalId}/publish`,
    { headers: { authorization: `Bearer ${rivertonToken}` } },
  );
  expect(published.status()).toBe(200);

  await page.context().clearCookies();
  await login(page, "admin@northport.test", "northport.localhost");
  const northportToken = await accessToken(page);

  // Staff read and publish: the row does not exist for the other tenant, so
  // the answer is 404 (never a 403 that would confirm the id exists).
  const foreignRead = await request.get(
    `${SERVICE}/participation/proposals/${proposalId}`,
    { headers: { authorization: `Bearer ${northportToken}` } },
  );
  expect(foreignRead.status()).toBe(404);
  const foreignPublish = await request.post(
    `${SERVICE}/participation/proposals/${proposalId}/publish`,
    { headers: { authorization: `Bearer ${northportToken}` } },
  );
  expect(foreignPublish.status()).toBe(404);

  // Public paths are tenant-scoped by host: visible at Riverton, 404 at Northport.
  const rivertonPublic = await request.get(
    `${SERVICE}/public/proposals/${proposalId}`,
    { headers: { host: "riverton.localhost" } },
  );
  expect(rivertonPublic.status()).toBe(200);
  const northportPublic = await request.get(
    `${SERVICE}/public/proposals/${proposalId}`,
    { headers: { host: "northport.localhost" } },
  );
  expect(northportPublic.status()).toBe(404);
  const foreignPage = await page.goto(
    `http://northport.localhost:3000/proposals/${proposalId}`,
  );
  expect(foreignPage?.status()).toBe(404);
});
