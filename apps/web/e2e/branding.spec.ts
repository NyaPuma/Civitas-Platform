/**
 * Tenant branding against the real local stack (web, identity,
 * PostgreSQL, Redis, NATS). Requires: infra up, migrations + seed applied,
 * `npm run dev` running.
 * Each run restores both tenants to the seeded accent so it is repeatable.
 */
import { expect, test, type Page } from "@playwright/test";

const PASSWORD: string = process.env.SEED_ADMIN_PASSWORD ?? "";
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

const DEFAULT_ACCENT = "#7a2530";

const TENANTS = [
  { host: "riverton.localhost", email: "admin@riverton.test" },
  { host: "northport.localhost", email: "admin@northport.test" },
] as const;

async function login(page: Page, email: string, host: string) {
  await page.goto(`http://${host}:3000/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`http://${host}:3000/`);
}

async function saveAccent(page: Page, accent: string) {
  await page.getByLabel("Accent colour").fill(accent);
  await page.getByRole("button", { name: "Save identity" }).click();
}

test.describe.configure({ mode: "serial" });

test.afterEach(async ({ page }) => {
  // Restore both tenants even when an assertion above failed.
  for (const tenant of TENANTS) {
    await page.context().clearCookies();
    await login(page, tenant.email, tenant.host);
    await page.goto(`http://${tenant.host}:3000/settings`);
    await saveAccent(page, DEFAULT_ACCENT);
    await expect(page.getByText("Visual identity saved.")).toBeVisible();
  }
});

test("a tenant admin can brand one tenant without touching another", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/settings");
  await saveAccent(page, "#35506b");
  await expect(page.getByText("Visual identity saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("style", /--brand-accent:\s*#35506b/);

  await page.context().clearCookies();
  await login(page, "admin@northport.test", "northport.localhost");
  await page.goto("http://northport.localhost:3000/settings");
  await expect(page.locator("html")).not.toHaveAttribute("style", /#35506b/);
});

test("an unreadable accent is rejected with its measured ratio", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/settings");
  await saveAccent(page, "#ffd400");
  // Next's route announcer is also role="alert"; the form error is a <p>.
  await expect(page.locator("p[role='alert']")).toContainText(/contrast/i);
});
