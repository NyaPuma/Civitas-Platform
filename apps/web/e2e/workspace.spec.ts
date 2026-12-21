/**
 * The operational workspace and its administration boards against the real
 * local stack. Requires: infra up, migrations + seed applied, `npm run dev`.
 */
import { expect, test, type Page } from "@playwright/test";
import { login } from "./auth";

/** Switches via the locale bar and waits for the preference to be stored. */
async function switchLocale(page: Page, code: string) {
  const response = page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname === "/api/locale" &&
      candidate.request().method() === "POST",
  );
  await page.locator(".locale-bar select").selectOption(code);
  expect((await response).ok()).toBe(true);
}

test("the workspace shows live operational state and the admin sections are gated", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await expect(page.getByRole("heading", { name: "Operational feed" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /workspace/i })).toBeVisible();
  await page.getByRole("link", { name: "Team" }).click();
  await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
});

test("record pages carry their reference and state in the rail", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/territorial");
  await expect(page.getByRole("complementary", { name: /record/i })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /record/i })).toContainText(/TA-|draft/i);
});

test("mobile and RTL keep the shell usable", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://riverton.localhost:3000/workspace");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  // Below 1024 px the section navigation lives in the menu disclosure.
  await page.locator(".civic-menu summary").click();
  await expect(page.getByRole("navigation")).toBeVisible();

  await page.goto("http://riverton.localhost:3000/");
  await switchLocale(page, "ar-AE");
  try {
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const rtlOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(rtlOverflow).toBeLessThanOrEqual(1);
  } finally {
    // Restore shared state even when an assertion above failed: the switcher
    // rewrites the cookie and, when signed in, the saved user preference.
    await switchLocale(page, "en-GB");
  }
});

test("the support directory links staff to the management board", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/support-points");
  await page.getByRole("link", { name: "Municipal administration" }).click();
  await expect(page).toHaveURL("http://riverton.localhost:3000/support-points/manage");
  await expect(page.getByRole("heading", { name: "Support points" })).toBeVisible();
});

test("signing out from the masthead clears the session", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("http://riverton.localhost:3000/workspace");
  await expect(page).toHaveURL(/\/login/);
});
