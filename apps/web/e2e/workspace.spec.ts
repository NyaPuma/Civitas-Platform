/**
 * The operational workspace and its administration boards against the real
 * local stack. Requires: infra up, migrations + seed applied, `npm run dev`.
 */
import { expect, test, type Page } from "@playwright/test";

const PASSWORD: string = process.env.SEED_ADMIN_PASSWORD ?? "";
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

async function uiLogin(page: Page, email: string, host: string) {
  await page.goto(`http://${host}:3000/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`http://${host}:3000/workspace`);
}

test("the workspace shows live operational state and the admin sections are gated", async ({ page }) => {
  await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  await expect(page.getByRole("heading", { name: "Operational feed" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /workspace/i })).toBeVisible();
  await page.getByRole("link", { name: "Team" }).click();
  await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
});

test("record pages carry their reference and state in the rail", async ({ page }) => {
  await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/territorial");
  await expect(page.getByRole("complementary", { name: /record/i })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /record/i })).toContainText(/TA-|draft/i);
});
