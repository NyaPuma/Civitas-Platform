/**
 * Tenant branding against the real local stack (web, identity,
 * PostgreSQL, Redis, NATS). Requires: infra up, migrations + seed applied,
 * `npm run dev` running.
 * Each run restores both tenants (colours, font, logo) and the locale so it is
 * repeatable, even when an assertion fails halfway.
 */
import { expect, test, type Page } from "@playwright/test";

const PASSWORD: string = process.env.SEED_ADMIN_PASSWORD ?? "";
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

const DEFAULT_ACCENT = "#7a2530";
const DEFAULT_SURFACE = "#f6f1e6";
const DEFAULT_FONT = "hyperlegible";
const DRAFT_ACCENT = "#35506b";

// A valid 1x1 transparent PNG: the smallest image the logo endpoint accepts.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const LOGO_ALT = "E2E municipal seal";

const TENANTS = [
  { host: "riverton.localhost", email: "admin@riverton.test" },
  { host: "northport.localhost", email: "admin@northport.test" },
] as const;

async function login(page: Page, email: string, host: string) {
  await page.goto(`http://${host}:3000/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`http://${host}:3000/workspace`);
}

async function openSettings(page: Page, email: string, host: string) {
  await login(page, email, host);
  await page.goto(`http://${host}:3000/settings`);
}

/** Switches through the locale bar using the option value (locale code). */
async function switchLocale(page: Page, code: string) {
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

/**
 * Restores one tenant to its seeded identity. The saved user locale outranks
 * the cookie, so it is reset first through the switcher (the select works by
 * option value even while the interface is still in another language).
 */
async function restoreTenant(
  page: Page,
  tenant: (typeof TENANTS)[number],
): Promise<void> {
  await page.context().clearCookies();
  await login(page, tenant.email, tenant.host);
  await page.goto(`http://${tenant.host}:3000/settings`);
  if ((await page.locator(".locale-bar select").inputValue()) !== "en-GB") {
    await switchLocale(page, "en-GB");
  }
  if (await page.getByRole("button", { name: "Remove logo" }).count()) {
    await page.getByRole("button", { name: "Remove logo" }).click();
    await expect(page.getByText("Logo removed.")).toBeVisible();
  }
  await page.getByLabel("Surface tint").fill(DEFAULT_SURFACE);
  await page.getByLabel("Accent colour").fill(DEFAULT_ACCENT);
  await page.getByLabel("Brand font").selectOption(DEFAULT_FONT);
  await page.getByRole("button", { name: "Save identity" }).click();
  await expect(page.getByText("Visual identity saved.")).toBeVisible();
}

/** Polls until the page, header, preview and contrast panel fit their boxes. */
async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const excess = await page.evaluate(() => {
        const overflow = (selector: string) => {
          const element = document.querySelector(selector);
          return element ? element.scrollWidth - element.clientWidth : 0;
        };
        return {
          page: document.documentElement.scrollWidth - window.innerWidth,
          header: overflow("header.civic-masthead"),
          preview: overflow(".branding-preview"),
          contrast: overflow(".contrast-check"),
        };
      });
      return Object.entries(excess)
        .filter(([, pixels]) => pixels > 1)
        .map(([name, pixels]) => `${name}: ${pixels}px`);
    })
    .toEqual([]);
}

// The UI restore in afterEach logs into both tenants; Next dev compiles each
// route on first hit, which can exceed the default per-test budget on a cold run.
test.describe.configure({ mode: "serial", timeout: 180_000 });

test.afterEach(async ({ page }) => {
  // Restore both tenants even when an assertion above failed.
  for (const tenant of TENANTS) {
    await restoreTenant(page, tenant);
  }
});

test("a tenant admin can brand one tenant without touching another", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/settings");
  await page.getByLabel("Accent colour").fill(DRAFT_ACCENT);
  await page.getByRole("button", { name: "Save identity" }).click();
  await expect(page.getByText("Visual identity saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("style", /--brand-accent:\s*#35506b/);

  // The public header belongs to Riverton and carries its saved accent.
  await page.goto("http://riverton.localhost:3000/");
  await expect(page.locator("header.civic-masthead .app-tenant-name")).toHaveText("Riverton");
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundImage))
    .toContain("rgb(53, 80, 107)");

  await page.context().clearCookies();
  await login(page, "admin@northport.test", "northport.localhost");
  await expect(page.locator("header.civic-masthead .app-tenant-name")).toHaveText("Northport");
  await expect(page.locator("html")).not.toHaveAttribute("style", /#35506b/);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).not.toContain(
    "rgb(53, 80, 107)",
  );
});

test("an unreadable accent is explained, suggested and blocks saving", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  await page.getByLabel("Accent colour").fill("#ffd400");

  const panel = page.getByRole("region", { name: "Contrast check" });
  await expect(panel.getByText(/White text on this accent is \d+\.\d{2}:1; it needs 4\.5:1/)).toBeVisible();
  await expect(panel.getByText(/Dark text on this surface is \d+\.\d{2}:1; it needs 4\.5:1/)).toBeVisible();
  await expect(panel.getByText(/This accent on the surface is \d+\.\d{2}:1; it needs 3:1/)).toBeVisible();
  await expect(panel.getByText("Fail", { exact: true }).first()).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Use #/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Save identity" })).toBeDisabled();
});

test("an incomplete colour is invalid and blocks saving", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  await page.getByLabel("Accent colour").fill("#ff");

  const panel = page.getByRole("region", { name: "Contrast check" });
  await expect(panel.getByText(/Enter a complete hex colour/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save identity" })).toBeDisabled();
});

test("a suggestion fixes the contrast and re-enables saving", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  await page.getByLabel("Accent colour").fill("#ffd400");

  const save = page.getByRole("button", { name: "Save identity" });
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: /^Use #/ }).first().click();
  await expect(save).toBeEnabled();
  await expect(
    page.getByRole("region", { name: "Contrast check" }).getByText("Fail", { exact: true }),
  ).toHaveCount(0);
});

test("the identity service still rejects an inaccessible accent when the client gate is bypassed", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  await page.getByLabel("Accent colour").fill("#ffd400");
  // The save button is disabled, so submit the form directly to prove the
  // server remains the authority for contrast.
  await page
    .locator("form", { has: page.getByRole("button", { name: "Save identity" }) })
    .evaluate((form: HTMLFormElement) => form.requestSubmit());
  // Next's route announcer is also role="alert"; the form error is a <p>.
  await expect(page.locator("p[role='alert']")).toContainText(/contrast/i);
});

test("a logo uploaded in Settings shows in the header and preview until removed", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  const header = page.locator("header.civic-masthead");
  await expect(header.locator(".tenant-wordmark")).toHaveText("Civitas");
  await expect(header.locator("img")).toHaveCount(0);

  await page.getByLabel(/Logo file/).setInputFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: PNG_1X1,
  });
  await page.getByLabel("Logo alt text").fill(LOGO_ALT);
  await page.getByRole("button", { name: "Upload logo" }).click();
  await expect(page.getByText("Logo updated.")).toBeVisible();

  const preview = page.getByRole("region", { name: "Municipal services preview" });
  await expect(preview.locator("img")).toHaveAttribute("alt", LOGO_ALT);
  await expect(preview.locator(".tenant-wordmark")).toHaveCount(0);

  await page.reload();
  await expect(page.locator("header.civic-masthead img")).toHaveAttribute("alt", LOGO_ALT);
  await expect(page.locator("header.civic-masthead .tenant-wordmark")).toHaveCount(0);

  await page.getByRole("button", { name: "Remove logo" }).click();
  await expect(page.getByText("Logo removed.")).toBeVisible();
  await page.reload();
  await expect(page.locator("header.civic-masthead .tenant-wordmark")).toHaveText("Civitas");
  await expect(page.locator("header.civic-masthead img")).toHaveCount(0);
});

test("changing the brand font restyles the preview heading", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  const heading = page.locator("#branding-preview-heading");
  const initial = await heading.evaluate((element) => getComputedStyle(element).fontFamily);

  await page.getByLabel("Brand font").selectOption("plex-sans");
  await expect(page.getByLabel("Brand font")).toHaveValue("plex-sans");
  await expect
    .poll(() => heading.evaluate((element) => getComputedStyle(element).fontFamily))
    .not.toBe(initial);
  await expect(heading).toHaveCSS("font-family", /IBM Plex Sans/);
});

test("the preview shows a draft accent before saving and the saved band matches", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  const previewButton = page
    .getByRole("region", { name: "Municipal services preview" })
    .locator("button.button")
    .first();
  const band = () => page.evaluate(() => getComputedStyle(document.body).backgroundImage);

  await page.getByLabel("Accent colour").fill(DRAFT_ACCENT);
  await expect(previewButton).toHaveCSS("background-color", "rgb(53, 80, 107)");
  expect(await band()).not.toContain("rgb(53, 80, 107)");

  await page.getByRole("button", { name: "Save identity" }).click();
  await expect(page.getByText("Visual identity saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("style", /--brand-accent:\s*#35506b/);
  await expect.poll(band).toContain("rgb(53, 80, 107)");
});

test("a viewer sees the branding form disabled", async ({ page }) => {
  await openSettings(page, "viewer@riverton.test", "riverton.localhost");

  await expect(page.getByLabel("Accent colour")).toBeDisabled();
  await expect(page.getByLabel("Surface tint")).toBeDisabled();
  await expect(page.getByLabel("Brand font")).toBeDisabled();
  await expect(page.getByLabel(/Logo file/)).toBeDisabled();
  await expect(page.getByLabel("Logo alt text")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Upload logo" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save identity" })).toBeDisabled();
  await expect(
    page.getByText("Only tenant administrators can change the visual identity."),
  ).toBeVisible();
});

test("the public portal and the backoffice show the same tenant identity", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  await page.getByLabel("Accent colour").fill(DRAFT_ACCENT);
  await page.getByRole("button", { name: "Save identity" }).click();
  await expect(page.getByText("Visual identity saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("style", /--brand-accent:\s*#35506b/);

  const snapshot = async () => ({
    tenant: await page.locator("header.civic-masthead .app-tenant-name").innerText(),
    logo: (await page.locator("header.civic-masthead .tenant-wordmark").count())
      ? "wordmark"
      : await page.locator("header.civic-masthead img").getAttribute("alt"),
    // Resolved token values: the raw style attribute is serialized differently
    // by the server and by React after a client refresh.
    tokens: await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return ["--brand-accent", "--brand-surface", "--brand-accent-ink", "--brand-font"]
        .map((name) => `${name}=${style.getPropertyValue(name).trim()}`)
        .join(";");
    }),
  });
  const backoffice = await snapshot();

  await page.goto("http://riverton.localhost:3000/");
  expect(await snapshot()).toEqual(backoffice);
});

test("the header and contrast panel fit at 390 px", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  await page.setViewportSize({ width: 390, height: 844 });

  await expect(page.getByRole("region", { name: "Contrast check" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("Arabic renders the header and preview right-to-left without overflow", async ({ page }) => {
  await openSettings(page, "admin@riverton.test", "riverton.localhost");
  await switchLocale(page, "ar-AE");

  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect
    .poll(() =>
      page.locator("header.civic-masthead").evaluate((element) => getComputedStyle(element).direction),
    )
    .toBe("rtl");
  await expect
    .poll(() =>
      page.locator("section.branding-preview").evaluate((element) => getComputedStyle(element).direction),
    )
    .toBe("rtl");

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
});
