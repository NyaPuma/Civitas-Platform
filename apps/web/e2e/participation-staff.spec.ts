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
): Promise<string> {
  const response = await request.post(`${SERVICE}/public/proposals`, {
    headers: { host: "riverton.localhost" },
    data: {
      cycleId,
      title,
      description:
        "Plant native trees along the riverside avenue so the walkway has shade in summer.",
      category: "environment",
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
  const revisedReference = await submitProposal(request, cycleId, revisedTitle);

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

  await page.goto(`${HOST}/proposals/${revisedId}`);
  await expect(
    page.getByRole("heading", { name: `${revisedTitle} (revised)` }),
  ).toBeVisible();
  await expect(page.getByText("Revised by the municipality")).toBeVisible();

  // Phone width keeps the board usable without horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${HOST}/participation/review`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
