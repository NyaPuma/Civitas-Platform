/**
 * Shared sign-in helper for the browser suites. The password comes from the
 * seeded development fixtures (SEED_ADMIN_PASSWORD).
 */
import type { Page } from "@playwright/test";

const PASSWORD: string = process.env.SEED_ADMIN_PASSWORD ?? "";
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

/** Signs in through the real login form and waits for the workspace. */
export async function login(
  page: Page,
  email = "admin@riverton.test",
  host = "riverton.localhost",
): Promise<void> {
  await page.goto(`http://${host}:3000/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`http://${host}:3000/workspace`);
}
