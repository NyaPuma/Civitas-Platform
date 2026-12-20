/**
 * Locale switching against the real local stack (web, identity,
 * PostgreSQL, Redis, NATS). Requires: infra up, migrations + seed applied,
 * `npm run dev` running.
 * Each test restores English (UK) for the cookie and the signed-in user so
 * later suites keep the unchanged en-GB default.
 */
import { expect, test, type Page } from "@playwright/test";

const PASSWORD: string = process.env.SEED_ADMIN_PASSWORD ?? "";
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

const HOST = "http://riverton.localhost:3000";
const ADMIN = "admin@riverton.test";

async function login(page: Page) {
  await page.goto(`${HOST}/login`);
  await page.getByLabel("Email").fill(ADMIN);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${HOST}/workspace`);
}

/** Switches via the locale bar using the option value (locale code). */
async function switchLocale(page: Page, code: string) {
  const response = page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname === "/api/locale" &&
      candidate.request().method() === "POST",
  );
  await page.locator(".locale-bar select").selectOption(code);
  expect((await response).ok()).toBe(true);
  await expect(page.locator("html")).toHaveAttribute("lang", code);
}

function horizontalOverflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
}

test.afterEach(async ({ page }) => {
  // Restore shared state even when an assertion above failed: the switcher
  // rewrites the cookie and, when signed in, the saved user preference.
  await page.goto(HOST);
  await switchLocale(page, "en-GB");
});

test("the switcher translates the interface and flips direction", async ({ page }) => {
  await page.goto(HOST);

  await switchLocale(page, "pt-PT");
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Iniciar sessão" }),
  ).toBeVisible();

  await switchLocale(page, "ar-AE");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("banner").getByRole("link", { name: "تسجيل الدخول" }),
  ).toBeVisible();

  await switchLocale(page, "ja-JP");
  await expect(
    page.getByRole("banner").getByRole("link", { name: "サインイン" }),
  ).toBeVisible();
});

test("a signed-in language choice is stored on the user", async ({ page, context }) => {
  await login(page);
  await switchLocale(page, "pt-PT");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");

  // Without the cookie only the saved user preference can keep Portuguese.
  await context.clearCookies({ name: "civitas_locale" });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
});

test("German at 390 px does not overflow horizontally", async ({ page }) => {
  await login(page);
  await switchLocale(page, "de-DE");
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(HOST);
  // The section navigation lives in the shell's menu disclosure below 1024 px.
  await page.locator(".civic-menu summary").click();
  await expect(page.getByRole("link", { name: "Einstellungen" })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

  await page.goto(`${HOST}/settings`);
  await expect(
    page.getByRole("heading", { name: "Profil der Kommune", level: 2 }),
  ).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
});

test("splits the public portal from the staff workspace", async ({ page, context }) => {
  await page.goto(`${HOST}/`);
  await expect(page.getByRole("heading", { name: "Public notices" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Operational feed" })).toHaveCount(0);

  const anonymous = await context.newPage();
  await anonymous.goto(`${HOST}/workspace`);
  await expect(anonymous).toHaveURL(/\/login/);
  await anonymous.close();

  await login(page);
  await expect(page).toHaveURL(`${HOST}/workspace`);
  await expect(page.getByRole("heading", { name: "Operational feed" })).toBeVisible();
});
