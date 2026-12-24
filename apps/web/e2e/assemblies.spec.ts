/**
 * The assembly record journey against the real local stack. A tenant admin
 * creates a meeting, agenda item and motion from the management UI, decides
 * the motion, publishes the meeting and records + publishes the official
 * voting outcome. A citizen then sees the published meeting and its outcome,
 * never a draft meeting, and an operator without `assembly:manage` cannot
 * manage meetings.
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 */
import { expect, test, type Page } from "@playwright/test";
import { login } from "./auth";

const HOST = "http://riverton.localhost:3000";
const SERVICE = process.env.PARTICIPATION_URL ?? "http://127.0.0.1:4008";

async function accessToken(page: Page): Promise<string> {
  const token = (await page.context().cookies()).find(
    (cookie) => cookie.name === "civitas_access",
  )?.value;
  expect(token).toBeTruthy();
  return token!;
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
}

test("staff publishes a meeting with its outcome; citizens see only that", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const meetingTitle = `Ordinary assembly ${stamp}`;
  const itemTitle = `Budget approval ${stamp}`;
  const motionText = `Approve the annual budget ${stamp}`;
  const draftTitle = `Unpublished assembly ${stamp}`;

  await login(page, "admin@riverton.test", "riverton.localhost");
  const token = await accessToken(page);

  // A draft meeting exists too: citizens must never see it.
  const draft = await request.post(`${SERVICE}/assemblies`, {
    headers: { authorization: `Bearer ${token}` },
    data: {
      title: draftTitle,
      type: "ordinary",
      startsAt: "2027-02-10T10:00:00.000Z",
      location: "Council chamber",
    },
  });
  expect(draft.status()).toBe(201);
  const draftId = ((await draft.json()) as { id: string }).id;

  // --- Staff creates the meeting from the management UI. ---
  await page.goto(`${HOST}/assemblies/manage`);
  await expect(
    page.getByRole("heading", { name: "Assembly management" }),
  ).toBeVisible();
  const createForm = page.getByRole("form", { name: "New meeting" });
  await createForm.getByLabel("Title", { exact: true }).fill(meetingTitle);
  await createForm.getByLabel("Type").selectOption("ordinary");
  await createForm.getByLabel("Starts at").fill("2027-01-10T10:00");
  await createForm.getByLabel("Location").fill("Council chamber");
  await createForm.getByRole("button", { name: "Create meeting" }).click();

  const meetingLink = page.getByRole("link", { name: meetingTitle });
  await expect(meetingLink).toBeVisible();
  await meetingLink.click();
  await expect(
    page.getByRole("heading", { name: meetingTitle }),
  ).toBeVisible();
  const meetingId = new URL(page.url()).pathname.split("/")[2];
  expect(meetingId).toBeTruthy();

  // --- Agenda item and motion from the UI. ---
  const itemRegion = page.getByRole("region", { name: "Agenda" });
  const agendaForm = itemRegion.getByRole("form", { name: "Add agenda item" });
  await agendaForm.getByLabel("Position").fill("1");
  await agendaForm.getByLabel("Agenda item title").fill(itemTitle);
  await agendaForm.getByRole("button", { name: "Add agenda item" }).click();
  await expect(page.getByText(itemTitle)).toBeVisible();

  const itemSection = page.getByRole("region", { name: itemTitle });
  await itemSection.getByLabel("Motion text").fill(motionText);
  await itemSection.getByRole("button", { name: "Add motion" }).click();

  const motionSection = page.getByRole("region", { name: motionText });
  await expect(motionSection).toBeVisible();

  // --- Publish the meeting, decide the motion, record and publish the vote.
  // The voting record gate needs a decided motion in a published meeting.
  const meetingSection = page.getByRole("region", { name: meetingTitle });
  await meetingSection.getByRole("button", { name: "Scheduled" }).click();
  await expect(
    meetingSection.getByRole("button", { name: "Published" }),
  ).toBeVisible();
  await meetingSection.getByRole("button", { name: "Published" }).click();

  await motionSection.getByRole("button", { name: "Submitted" }).click();
  await motionSection.getByRole("button", { name: "Approved" }).click();

  const voteForm = motionSection.getByRole("form", {
    name: "Record voting outcome",
  });
  // The label/summary spelling follows the resolved locale (en-GB "favour"
  // vs en-US "favor"); accept both so the spec is locale-independent.
  await voteForm.getByLabel(/Votes in favou?r/).fill("7");
  await voteForm.getByLabel("Votes against").fill("2");
  await voteForm.getByLabel("Abstentions").fill("1");
  await voteForm.getByRole("button", { name: "Record outcome" }).click();

  await expect(
    motionSection.getByText(/7 in favou?r · 2 against · 1 abstentions/),
  ).toBeVisible();

  // A recorded but unpublished outcome is staff-only: the public detail has
  // no voting record at all yet.
  const unpublished = await request.get(
    `${SERVICE}/public/assemblies/${meetingId}`,
    { headers: { host: "riverton.localhost" } },
  );
  expect(unpublished.status()).toBe(200);
  const unpublishedBody = (await unpublished.json()) as {
    agendaItems: Array<{ motions: Array<{ votingRecords: unknown[] }> }>;
  };
  expect(
    unpublishedBody.agendaItems.flatMap((item) =>
      item.motions.flatMap((motion) => motion.votingRecords),
    ),
  ).toHaveLength(0);

  await motionSection
    .getByRole("button", { name: "Publish", exact: true })
    .click();
  await expect(
    motionSection.getByRole("button", { name: "Publish", exact: true }),
  ).toHaveCount(0);

  // --- An operator without assembly:manage gets the denial, not the board. ---
  await page.context().clearCookies();
  await login(page, "ops@riverton.test", "riverton.localhost");
  await page.goto(`${HOST}/assemblies/manage`);
  await expect(page.getByText(/do not have permission/i)).toBeVisible();
  await expect(
    page.getByRole("form", { name: "New meeting" }),
  ).toHaveCount(0);
  await page.goto(`${HOST}/assemblies/${draftId}/manage`);
  await expect(page.getByText(/do not have permission/i)).toBeVisible();

  // --- The citizen sees the published meeting and its outcome only. ---
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "civitas_locale", value: "en-GB", url: HOST },
  ]);
  await page.goto(`${HOST}/assemblies`);
  await expect(
    page.getByRole("heading", { name: "Municipal assemblies" }),
  ).toBeVisible();
  await expect(page.getByText(draftTitle)).toHaveCount(0);

  const citizenLink = page.getByRole("link", { name: meetingTitle });
  await expect(citizenLink).toBeVisible();
  await citizenLink.click();
  await expect(
    page.getByRole("heading", { name: meetingTitle }),
  ).toBeVisible();
  await expect(page.getByText(itemTitle)).toBeVisible();
  await expect(page.getByText(motionText)).toBeVisible();
  await expect(
    page.getByText(/7 in favou?r · 2 against · 1 abstentions/),
  ).toBeVisible();
  await expect(page.getByText(draftTitle)).toHaveCount(0);

  // The published record is aggregate only: totals and a publication date,
  // never a voter identity or hash.
  const publicDetail = await request.get(
    `${SERVICE}/public/assemblies/${meetingId}`,
    { headers: { host: "riverton.localhost" } },
  );
  expect(publicDetail.status()).toBe(200);
  const publicBody = (await publicDetail.json()) as {
    agendaItems: Array<{
      motions: Array<{ votingRecords: Array<Record<string, unknown>> }>;
    }>;
  };
  const records = publicBody.agendaItems.flatMap((item) =>
    item.motions.flatMap((motion) => motion.votingRecords),
  );
  expect(records).toHaveLength(1);
  expect(Object.keys(records[0]!).sort()).toEqual([
    "abstentions",
    "id",
    "motionId",
    "outcome",
    "publishedAt",
    "votesAgainst",
    "votesFor",
  ]);

  const draftPage = await page.goto(`${HOST}/assemblies/${draftId}`);
  expect(draftPage?.status()).toBe(404);

  // Phone width keeps every surface usable without horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/assemblies", `/assemblies/${draftId}`]) {
    await page.goto(`${HOST}${path}`);
    expect(await overflow(page), path).toBeLessThanOrEqual(1);
  }
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "civitas_locale", value: "en-GB", url: HOST },
  ]);
  await page.goto(`${HOST}/assemblies`);
  expect(await overflow(page)).toBeLessThanOrEqual(1);

  // Right-to-left (ar-AE) keeps the public assembly pages readable too.
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "civitas_locale", value: "ar-AE", url: HOST },
  ]);
  for (const path of ["/assemblies", `/assemblies/${meetingId}`]) {
    await page.goto(`${HOST}${path}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    expect(await overflow(page), path).toBeLessThanOrEqual(1);
  }
});
