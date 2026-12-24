/**
 * The citizen participation portal against the real local stack. A staff
 * administrator creates one draft and one published cycle through the
 * participation API; the citizen (signed out) must see only the published one,
 * with its dates and budget, and never the draft.
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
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

async function createCycle(
  request: APIRequestContext,
  token: string,
  name: string,
): Promise<{ id: string; version: number }> {
  const response = await request.post(`${SERVICE}/participation/cycles`, {
    headers: { authorization: `Bearer ${token}` },
    data: { name, description: "Orçamento participativo", ...cycleWindow },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; version: number };
}

test("a citizen discovers a published cycle and never sees a draft", async ({
  page,
  request,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const token = (await page.context().cookies()).find(
    (cookie) => cookie.name === "civitas_access",
  )?.value;
  expect(token).toBeTruthy();

  const stamp = Date.now();
  const publishedName = `OP E2E ${stamp}`;
  const draftName = `Draft E2E ${stamp}`;
  const published = await createCycle(request, token!, publishedName);
  await createCycle(request, token!, draftName);
  const transition = await request.post(
    `${SERVICE}/participation/cycles/${published.id}/transition`,
    {
      headers: { authorization: `Bearer ${token}` },
      data: { action: "publish", expectedVersion: published.version },
    },
  );
  expect(transition.status()).toBe(200);

  // The citizen is anonymous and reads in en-GB.
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "civitas_locale", value: "en-GB", url: HOST },
  ]);
  await page.goto(`${HOST}/participation`);
  await expect(
    page.getByRole("heading", { name: "Participatory budgeting" }),
  ).toBeVisible();

  const cycleLink = page.getByRole("link", { name: publishedName, exact: true });
  await expect(cycleLink).toBeVisible();
  await expect(page.getByText(draftName)).toHaveCount(0);
  await expect(page.getByText(/draft/i)).toHaveCount(0);

  await cycleLink.click();
  await expect(
    page.getByRole("heading", { name: publishedName }),
  ).toBeVisible();
  const budget = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "EUR",
  }).format(cycleWindow.budgetCents / 100);
  await expect(page.getByText(budget, { exact: false })).toBeVisible();
  const submissionDate = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(cycleWindow.submissionOpensAt));
  await expect(page.getByText(submissionDate, { exact: false })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /participat/i })).toBeVisible();
  await expect(page.getByText(/draft/i)).toHaveCount(0);

  // Phone width keeps both records usable without horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/participation", `/participation/${published.id}`]) {
    await page.goto(`${HOST}${path}`);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});

test("a citizen submits a proposal in Portuguese and it stays private", async ({
  page,
  request,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const token = (await page.context().cookies()).find(
    (cookie) => cookie.name === "civitas_access",
  )?.value;
  expect(token).toBeTruthy();
  const stamp = Date.now();
  const cycle = await createCycle(request, token!, `OP Propostas ${stamp}`);
  const transition = await request.post(
    `${SERVICE}/participation/cycles/${cycle.id}/transition`,
    {
      headers: { authorization: `Bearer ${token}` },
      data: { action: "publish", expectedVersion: cycle.version },
    },
  );
  expect(transition.status()).toBe(200);

  // The citizen is anonymous and reads in Portuguese.
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "civitas_locale", value: "pt-PT", url: HOST },
  ]);
  await page.goto(`${HOST}/participation/${cycle.id}`);

  const title = `Mais sombra na avenida ${stamp}`;
  await page.getByLabel("Título").fill(title);
  await page
    .getByLabel("Descrição")
    .fill("Plantar árvores autóctones ao longo da avenida ribeirinha para dar sombra no verão.");
  await page.getByLabel("Categoria").selectOption("environment");
  await page.getByRole("button", { name: "Submeter proposta" }).click();

  const receipt = page.getByRole("status");
  await expect(receipt).toBeVisible();
  await expect(receipt).toContainText("Proposta recebida");
  await expect(receipt).toContainText(/PB-\d{4}-\d+/);

  // A submitted proposal is moderated first: it is not on any public path.
  const publicList = await request.get(`${HOST}/api/public/proposals`);
  expect(publicList.status()).toBe(200);
  expect(await publicList.text()).not.toContain(title);
  await expect(page.getByText(title)).toHaveCount(0);

  // The staff board knows the proposal, but its id has no public detail yet.
  const reference = (await receipt.innerText()).match(/PB-\d{4}-\d+/)?.[0];
  expect(reference).toBeTruthy();
  const staffList = await request.get(`${SERVICE}/participation/proposals`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(staffList.status()).toBe(200);
  const submitted = (
    (await staffList.json()) as {
      items: Array<{ id: string; reference: string }>;
    }
  ).items.find((item) => item.reference === reference);
  expect(submitted, reference).toBeTruthy();
  const publicDetail = await request.get(
    `${SERVICE}/public/proposals/${submitted!.id}`,
    { headers: { host: "riverton.localhost" } },
  );
  expect(publicDetail.status()).toBe(404);
  const detailPage = await page.goto(`${HOST}/proposals/${submitted!.id}`);
  expect(detailPage?.status()).toBe(404);
});

test("the public pages render right-to-left without overflow at 390 px", async ({
  page,
  request,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const token = (await page.context().cookies()).find(
    (cookie) => cookie.name === "civitas_access",
  )?.value;
  expect(token).toBeTruthy();
  const cycle = await createCycle(request, token!, `OP RTL ${Date.now()}`);
  const transition = await request.post(
    `${SERVICE}/participation/cycles/${cycle.id}/transition`,
    {
      headers: { authorization: `Bearer ${token}` },
      data: { action: "publish", expectedVersion: cycle.version },
    },
  );
  expect(transition.status()).toBe(200);

  // Arabic (UAE) is a right-to-left locale: the document must say so.
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "civitas_locale", value: "ar-AE", url: HOST },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    "/participation",
    `/participation/${cycle.id}`,
    "/assemblies",
  ]) {
    await page.goto(`${HOST}${path}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar-AE");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
