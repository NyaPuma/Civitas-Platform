/**
 * Domain-label localization against the real local stack (web, identity,
 * operations, content, geospatial, realtime, PostgreSQL, Redis, NATS).
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 *
 * Catalog strings are read from messages/<locale>.json instead of being
 * copied here, so the assertions always compare the UI against the shipped
 * translations. Locale state is restored to en-GB after every test because it
 * is stored on the shared seeded administrator.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { login } from "./auth";

const HOST = "http://riverton.localhost:3000";
const ADMIN = "admin@riverton.test";
const RUN = Date.now().toString(36);

const catalogs = new Map<string, Record<string, unknown>>();

function catalog(locale: string): Record<string, unknown> {
  let messages = catalogs.get(locale);
  if (!messages) {
    messages = JSON.parse(
      readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"),
    ) as Record<string, unknown>;
    catalogs.set(locale, messages);
  }
  return messages;
}

/** The catalog value for a dotted key; fails loudly instead of guessing. */
function message(locale: string, key: string): string {
  const value = key.split(".").reduce<unknown>((node, part) => {
    if (node && typeof node === "object" && part in node) {
      return (node as Record<string, unknown>)[part];
    }
    return undefined;
  }, catalog(locale));
  if (typeof value !== "string") {
    throw new Error(`Missing ${locale} catalog value for ${key}`);
  }
  return value;
}

/** Switches through the locale bar and waits until the document re-renders. */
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

/** Asserts each option text comes from the catalog while its value stays canonical. */
async function expectSelectOptions(
  select: Locator,
  locale: string,
  labels: Record<string, string>,
): Promise<void> {
  await expect(select).toBeVisible();
  for (const [value, key] of Object.entries(labels)) {
    await expect(select.locator(`option[value="${value}"]`)).toHaveText(
      message(locale, key),
    );
  }
  const values = await select
    .locator("option")
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    );
  expect(values).toEqual(Object.keys(labels));
}

const RESOURCE_KINDS = {
  vehicle: "resources.kinds.vehicle",
  team: "resources.kinds.team",
  equipment: "resources.kinds.equipment",
  facility: "resources.kinds.facility",
};

const NOTICE_SEVERITIES = {
  info: "notices.severities.info",
  warning: "notices.severities.warning",
  danger: "notices.severities.danger",
};

const NOTICE_VISIBILITIES = {
  public: "notices.visibilities.public",
  internal: "notices.visibilities.internal",
};

test.beforeEach(async ({ context }) => {
  // A crashed earlier run could have left another language saved on the
  // shared administrator; the login form itself only reads the cookie.
  await context.addCookies([
    { name: "civitas_locale", value: "en-GB", url: HOST },
  ]);
});

test.afterEach(async ({ page }) => {
  // The switcher rewrites both the cookie and the saved user preference.
  await page.goto(HOST);
  await switchLocale(page, "en-GB");
});

test("form option labels are translated while values stay canonical", async ({
  page,
}) => {
  await login(page, ADMIN);

  for (const locale of ["pt-PT", "de-DE"]) {
    await switchLocale(page, locale);

    await page.goto(`${HOST}/resources`);
    await expectSelectOptions(
      page.locator('select[name="kind"]'),
      locale,
      RESOURCE_KINDS,
    );

    await page.goto(`${HOST}/notices`);
    await expectSelectOptions(
      page.locator('select[name="severity"]'),
      locale,
      NOTICE_SEVERITIES,
    );
    await expectSelectOptions(
      page.locator('select[name="visibility"]'),
      locale,
      NOTICE_VISIBILITIES,
    );
  }

  // en-GB is the source catalog: the same option keeps its English label.
  await switchLocale(page, "en-GB");
  await page.goto(`${HOST}/resources`);
  await expect(
    page.locator('select[name="kind"] option[value="vehicle"]'),
  ).toHaveText(message("en-GB", "resources.kinds.vehicle"));
});

test("seeded members keep their canonical roles and show translated labels", async ({
  page,
}) => {
  await login(page, ADMIN);
  await switchLocale(page, "pt-PT");
  await page.goto(`${HOST}/team`);

  // The signed-in administrator's role badge is a translated label...
  const badge = page.locator(".civic-section-header .badge").first();
  await expect(badge).toHaveText(message("pt-PT", "team.roles.tenantAdmin"));
  await expect(badge).not.toHaveText("tenant_admin");

  // ...and every seeded member's role control keeps the API value while its
  // selected option is translated.
  const members = [
    { email: "admin@riverton.test", role: "tenant_admin", key: "team.roles.tenantAdmin" },
    { email: "ops@riverton.test", role: "operator", key: "team.roles.operator" },
    { email: "viewer@riverton.test", role: "viewer", key: "team.roles.viewer" },
  ] as const;
  for (const member of members) {
    const select = page
      .locator(".resource-item", { hasText: member.email })
      .locator("select");
    await expect(select).toHaveValue(member.role);
    await expect(select.locator("option:checked")).toHaveText(
      message("pt-PT", member.key),
    );
    await expect(select.locator("option:checked")).not.toHaveText(member.role);
  }
});

test("persisted values never change with language", async ({ page }) => {
  await login(page, ADMIN);
  await switchLocale(page, "pt-PT");
  await page.goto(`${HOST}/resources`);

  const name = `E2E localizado ${RUN}`;
  await page.locator('input[name="name"]').fill(name);
  await page.locator('select[name="kind"]').selectOption("vehicle");
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/resources" &&
      response.request().method() === "POST",
  );
  await page.locator('form.row-form button[type="submit"]').click();
  expect((await created).ok()).toBe(true);

  const row = page.locator(".resource-item", { hasText: name });
  await expect(row).toBeVisible();
  await expect(row.locator(".badge")).toHaveText(
    message("pt-PT", "resources.statuses.available"),
  );
  await expect(row.locator('option[value="available"]')).toHaveText(
    message("pt-PT", "resources.statuses.available"),
  );

  /** Reads the stored record back through the same API the UI uses. */
  async function storedValues() {
    return page.evaluate(async (resourceName) => {
      const response = await fetch("/api/resources", { cache: "no-store" });
      const body = (await response.json()) as {
        items: Array<{ name: string; kind: string; status: string }>;
      };
      return body.items.find((item) => item.name === resourceName) ?? null;
    }, name);
  }

  const stored = await storedValues();
  expect(stored).not.toBeNull();
  expect(stored?.kind).toBe("vehicle");
  expect(stored?.status).toBe("available");

  // Switching language re-renders the labels but must not rewrite the record.
  await switchLocale(page, "de-DE");
  await expect(row.locator(".badge")).toHaveText(
    message("de-DE", "resources.statuses.available"),
  );
  const afterSwitch = await storedValues();
  expect(afterSwitch?.kind).toBe("vehicle");
  expect(afterSwitch?.status).toBe("available");
});

test("no raw snake_case identifiers are visible", async ({ page }) => {
  await login(page, ADMIN);
  await switchLocale(page, "pt-PT");

  const pages = [
    "/workspace",
    "/resources",
    "/team",
    "/risks",
    "/support-points/manage",
    "/territorial",
  ];
  for (const path of pages) {
    await page.goto(`${HOST}${path}`);
    const labels = page.locator(
      ".badge:visible, .civic-stamp:visible, .severity:visible",
    );
    // Every page shows at least the signed-in role, so this is never vacuous.
    await expect(labels.first()).toBeVisible();
    const texts = (await labels.allInnerTexts()).map((text) => text.trim());
    const raw = texts.filter((text) => /^[a-z]+(_[a-z]+)+$/.test(text));
    expect(raw, `raw identifiers still visible on ${path}`).toEqual([]);
  }
});

test("Arabic workspace is right-to-left and fits a phone", async ({ page }) => {
  await login(page, ADMIN);
  await switchLocale(page, "ar-AE");

  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", { name: message("ar-AE", "dashboard.feedTitle") }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
