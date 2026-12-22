/**
 * Citizen suggestions end to end: in Portuguese, click the map, choose a
 * category, send the report, then confirm through the staff API that the
 * stored incident keeps canonical values and stays out of the public map
 * until staff accept it. Requires: infra up, migrations + seed applied,
 * `npm run dev` running.
 */
import { expect, test, type Page } from "@playwright/test";
import { login } from "./auth";

const HOST = "http://riverton.localhost:3000";
const ADMIN = "admin@riverton.test";

async function switchLocale(page: Page, code: string): Promise<void> {
  const response = page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname === "/api/locale" &&
      candidate.request().method() === "POST",
  );
  await page.locator(".locale-bar select").selectOption(code);
  expect((await response).ok()).toBe(true);
  await page.waitForFunction(
    (locale) => document.documentElement.lang === locale,
    code,
  );
}

test.afterEach(async ({ page }) => {
  // The anonymous choice is a cookie shared by later suites.
  await page.goto(HOST);
  await switchLocale(page, "en-GB");
});

test("a citizen reports a problem by clicking the map and staff keep canonical values", async ({
  page,
  browser,
}) => {
  await page.goto(`${HOST}/suggest`);
  await switchLocale(page, "pt-PT");
  await expect(
    page.getByRole("heading", { name: "Comunicar um problema" }),
  ).toBeVisible();

  // Clicking the map places the point and fills the coordinate fields.
  const map = page.locator(".suggest-map");
  await expect(map).toHaveAttribute("data-map-ready", "true");
  await map.click({ position: { x: 220, y: 120 } });
  await expect(page.locator('input[name="longitude"]')).not.toHaveValue("");
  await expect(page.locator('input[name="latitude"]')).not.toHaveValue("");

  await page.locator('select[name="category"]').selectOption("pothole");
  await page
    .locator('textarea[name="text"]')
    .fill(`Relato E2E ${Date.now().toString(36)}`);

  const submitted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/public/reports" &&
      response.request().method() === "POST",
  );
  await page.locator('form button[type="submit"]').click();
  expect((await submitted).status()).toBe(201);

  const receipt = page.locator("[data-report-reference]");
  await expect(receipt).toBeVisible();
  const reference = await receipt.getAttribute("data-report-reference");
  expect(reference).toMatch(/^[0-9a-f-]{36}$/i);

  // Staff read the same record back through the authenticated API.
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  try {
    await login(staff, ADMIN);
    const stored = await staff.evaluate(async (id) => {
      const response = await fetch("/api/incidents", { cache: "no-store" });
      if (!response.ok) return null;
      const body = (await response.json()) as {
        items: Array<{
          id: string;
          title: string;
          type: string;
          severity: string;
          status: string;
          source: string;
          reportCategory: string | null;
          geometry: { lon: number; lat: number } | null;
          version: number;
        }>;
      };
      return body.items.find((item) => item.id === id) ?? null;
    }, reference!);
    expect(stored).not.toBeNull();
    expect(stored).toMatchObject({
      id: reference,
      title: "Public report: pothole",
      type: "other",
      severity: "low",
      status: "reported",
      source: "public_report",
      reportCategory: "pothole",
    });
    expect(stored!.geometry).not.toBeNull();

    // The pending report never reaches the public projection.
    const publicReferences = await staff.evaluate(async () => {
      const response = await fetch("/api/public/pins", { cache: "no-store" });
      const body = (await response.json()) as {
        items: Array<{ reference: string }>;
      };
      return body.items.map((item) => item.reference);
    });
    expect(publicReferences).not.toContain(reference);

    // Keep the shared development database tidy.
    await staff.evaluate(async ({ id, version }) => {
      await fetch(`/api/incidents/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "resolved", expectedVersion: version }),
      });
    }, { id: reference!, version: stored!.version });
  } finally {
    await staffContext.close();
  }
});

test("an unknown host fails closed on /suggest", async ({ page }) => {
  await page.goto("http://unknown.localhost:3000/suggest");
  await expect(
    page.getByRole("heading", { name: "Unknown municipality" }),
  ).toBeVisible();
});
