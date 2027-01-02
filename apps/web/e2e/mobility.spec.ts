/**
 * Mobility portal and staff workspace against the real local stack.
 * Covers the public projections (never staff data), the licence verification
 * lookup, permission gating, works overlap reporting from the backend, and
 * GTFS import rejection of malformed archives.
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { login } from "./auth";

const PORTAL = "http://riverton.localhost:3000";

/**
 * The dev stack resolves the tenant per request against Postgres; under
 * load a first hit can land in the honest "unknown municipality" state.
 * Retry the navigation (never the assertions) a few times.
 */
async function gotoManage(page: Page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.goto(`${PORTAL}/mobility/manage`);
    try {
      await expect(
        page.getByRole("heading", { name: "Mobility management" }),
      ).toBeVisible({ timeout: 10_000 });
      return;
    } catch {
      if (attempt === 2) throw new Error("manage page never rendered");
    }
  }
}

// The assertions below read en-GB copy; pin the locale cookie so the suite
// does not depend on the host machine's negotiated language.
test.beforeEach(async ({ context }) => {
  await context.addCookies([
    { name: "civitas_locale", value: "en-GB", url: PORTAL },
  ]);
});

test("public mobility portal renders its sections without staff data", async ({
  page,
}) => {
  await page.goto(`${PORTAL}/mobility`);
  await expect(
    page.getByRole("heading", { name: "Mobility and public realm" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Public transport" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Public works" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "School transport" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Accessible streets" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Verify a space licence" }),
  ).toBeVisible();
  // Parking permits are staff-only and must never render anonymously.
  await expect(page.getByText("Parking permits")).toHaveCount(0);
});

test("licence verification reports an unknown code honestly", async ({
  page,
}) => {
  await page.goto(`${PORTAL}/mobility`);
  await page.getByLabel("Verification code").fill("LIC-NONEXISTENT");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(
    page.getByText(
      "No licence with this code was found for this municipality.",
    ),
  ).toBeVisible();
});

test("anonymous calls cannot read parking permits or open the workspace", async ({
  page,
}) => {
  const response = await page.request.get(
    `${PORTAL}/api/operations/mobility/parking-permits`,
  );
  expect(response.status()).toBe(401);

  await page.goto(`${PORTAL}/mobility/manage`);
  await page.waitForURL(`${PORTAL}/login`);
});

test("public mobility BFF never exposes staff namespaces", async ({
  page,
}) => {
  const response = await page.request.get(
    `${PORTAL}/api/public/mobility/parking-permits`,
  );
  expect(response.status()).toBe(404);
});

test("staff can register a permit and see overlapping works reported", async ({
  page,
}) => {
  await login(page);

  await gotoManage(page);

  const permits = page.getByRole("region", { name: "Parking permits" });
  await permits.getByLabel("Permit holder").fill("E2E Holder");
  await permits.getByLabel("Vehicle plate").fill("E2E-1234");
  await permits.getByLabel("Zone", { exact: true }).fill("Zone E2E");
  await permits.getByLabel("Valid from").fill("2027-01-01");
  await permits.getByLabel("Valid to").fill("2027-12-31");
  await page.getByRole("button", { name: "Register permit" }).click();
  await expect(
    page.getByText("E2E Holder · E2E-1234").first(),
  ).toBeVisible();

  const works = page.getByRole("region", {
    name: "Public works coordination",
  });
  const street = `Rua E2E Overlap ${Date.now()}`;
  for (const title of ["E2E works one", "E2E works two"]) {
    await works.getByLabel("Work title").fill(title);
    await works.getByLabel("Street", { exact: true }).fill(street);
    await works.getByLabel("Start date").fill("2027-02-01");
    await works.getByLabel("End date").fill("2027-02-10");
    await page.getByRole("button", { name: "Register work" }).click();
    // The form resets only after the service confirms the create.
    await expect(works.getByLabel("Work title")).toHaveValue("");
  }
  await expect(
    page.getByRole("heading", { name: "Overlapping works on this street" }),
  ).toBeVisible();
  await expect(page.getByText("E2E works one").first()).toBeVisible();
});

test("staff licence creation shows the public verification code", async ({
  page,
}) => {
  await login(page);
  await gotoManage(page);

  const licences = page.getByRole("region", { name: "Space licences" });
  await licences.getByLabel("Licence holder").fill("E2E Licensee");
  await licences.getByLabel("Location").fill("Praça E2E");
  await licences.getByLabel("Valid from").fill("2027-03-01");
  await licences.getByLabel("Valid to").fill("2027-09-30");
  await page.getByRole("button", { name: "Issue licence" }).click();

  const codeText = page.getByText(/Verification code: LIC-[0-9A-F]+/);
  await expect(codeText).toBeVisible();
  const code =
    (await codeText.innerText()).match(/LIC-[0-9A-F]+/)?.[0] ?? "";

  await page.goto(`${PORTAL}/mobility#licence-verify`);
  await page.getByLabel("Verification code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText(code)).toBeVisible();
  await expect(page.getByText("Praça E2E")).toBeVisible();
  // The public projection never shows the holder name.
  await expect(page.getByText("E2E Licensee")).toHaveCount(0);
});

test("GTFS import rejects malformed archives without breaking the page", async ({
  page,
}) => {
  await login(page);
  await gotoManage(page);
  await expect(
    page.getByRole("heading", { name: "GTFS timetable import" }),
  ).toBeVisible();

  await page.locator('input[name="gtfsFile"]').setInputFiles({
    name: "not-a-feed.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello"),
  });
  await page.getByRole("button", { name: "Import timetable" }).click();
  await expect(
    page.getByText("The selected file is not a ZIP archive."),
  ).toBeVisible();

  await page.locator('input[name="gtfsFile"]').setInputFiles({
    name: "broken.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("this is not a zip"),
  });
  await page.getByRole("button", { name: "Import timetable" }).click();
  await expect(
    page.getByText(
      "The import was rejected. Check that the archive is a valid GTFS feed and try again.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Mobility management" }),
  ).toBeVisible();
});

test("no serious accessibility violations on the mobility portal", async ({
  page,
}) => {
  await page.goto(`${PORTAL}/mobility`);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter((violation) =>
    ["serious", "critical"].includes(violation.impact ?? ""),
  );
  expect(serious).toEqual([]);
});

test.describe("mobile viewport", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("portal remains usable at 390px", async ({ page }) => {
    await page.goto(`${PORTAL}/mobility`);
    await expect(
      page.getByRole("heading", { name: "Verify a space licence" }),
    ).toBeVisible();
    await page.getByLabel("Verification code").fill("LIC-NONEXISTENT");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(
      page.getByText(
        "No licence with this code was found for this municipality.",
      ),
    ).toBeVisible();
  });
});
