/**
 * The public portal as the published edition, against the real local stack.
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 */
import { expect, test } from "@playwright/test";

test("public portal reads as an edition with authority and dates", async ({ page }) => {
  await page.goto("http://riverton.localhost:3000/");
  await expect(page.getByRole("heading", { name: "Public notices" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /edition/i })).toBeVisible();
  await expect(page.getByText("Riverton").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /sign in/i })).toBeVisible();
  await expect(page.getByText(/incident/i)).toHaveCount(0);
});
