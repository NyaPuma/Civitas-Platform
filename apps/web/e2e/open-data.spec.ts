import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { login } from "./auth";
import {
  ALPHA,
  BETA,
  removeOpenDataFixtures,
  resetOpenDataJourneyFixtures,
  seedOpenDataFixtures,
} from "./open-data-fixtures";

const desktop = { width: 1366, height: 900 };
const mobile = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.use({ locale: "en-GB" });

test.beforeAll(async () => {
  await seedOpenDataFixtures();
});

test.afterAll(async () => {
  await removeOpenDataFixtures();
});

async function openStaff(
  page: Page,
  tenant: typeof ALPHA | typeof BETA = ALPHA,
  email: string = ALPHA.adminEmail,
): Promise<void> {
  await login(page, email, tenant.host);
  await page.goto(`${tenant.origin}/workspace/open-data`);
  await expect(
    page.getByRole("heading", { name: "Open data datasets", level: 1 }),
  ).toBeVisible();
}

async function settle(page: Page): Promise<void> {
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

async function expectVisibleFocus(page: Page): Promise<void> {
  const focused = await page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
    };
  });
  expect(focused).not.toBeNull();
  expect(focused?.outlineStyle).not.toBe("none");
  expect(Number.parseFloat(focused?.outlineWidth ?? "0")).toBeGreaterThan(0);
}

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((violation) =>
        ["serious", "critical"].includes(violation.impact ?? ""),
      )
      .map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        targets: violation.nodes.map((node) => node.target.join(" ")),
      })),
  ).toEqual([]);
}

function editorForm(page: Page): Locator {
  return page.locator("form").filter({ has: page.locator('input[name="slug"]') });
}

async function expectStatus(page: Page, text: string): Promise<void> {
  await expect(
    page.locator("p[role='status']").filter({ hasText: text }).last(),
  ).toBeVisible();
}

test("staff configures, previews, publishes, updates and withdraws a dataset", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await openStaff(page);
  await page.getByRole("button", { name: "Create dataset" }).click();
  const form = editorForm(page);
  await expect(form).toBeVisible();
  await form.getByLabel("Title").fill("Alderbank harbour survey");
  await form.getByLabel("Slug").fill("harbour-survey");
  await form
    .getByLabel("Description")
    .fill("Fictitious harbour survey geometries for the catalogue lifecycle.");
  await form.getByLabel("Source layer").selectOption(ALPHA.lifecycleLayerId);
  await form.getByLabel("Keywords").fill("harbour, survey");
  await form.getByLabel("Categories").fill("environment");
  await form.getByLabel("Publisher").fill("Alderbank Harbour Team");
  await form.getByLabel("Contact").fill("staff@alderbank.test");
  await form.getByLabel("Minimum longitude").fill("2");
  await form.getByLabel("Minimum latitude").fill("41.1");
  await form.getByLabel("Maximum longitude").fill("1");
  await form.getByLabel("Maximum latitude").fill("41.3");
  await form.getByLabel("Coverage start").fill("2026-01-01T00:00");
  await form.getByLabel("Coverage end").fill("2026-12-31T23:59");
  await form.getByLabel("Publication date").fill("2026-04-01T09:00");
  await form.getByLabel("Modification date").fill("2026-04-01T09:00");
  await form.getByLabel("Provenance").fill("Fictitious harbour survey");
  await form.getByLabel("Property allowlist").fill("name, length_m");

  // The browser's native constraints do not compare the two coordinates;
  // the contract boundary must reject this invalid spatial coverage.
  await form.getByRole("button", { name: "Save dataset" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Check the dataset metadata" }),
  ).toBeVisible();

  await form.getByLabel("Minimum longitude").fill("-8.7");
  await form.getByLabel("Maximum longitude").fill("-8.5");
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/open-data/datasets" &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Save dataset" }).click();
  expect((await created).status()).toBe(201);
  await expectStatus(page, "Dataset saved");
  await expect(page.locator(".sr-only[role='status']")).toHaveText("Dataset saved");

  const preview = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith("/preview") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Preview staff projection" }).click();
  expect((await preview).status()).toBe(200);
  await expect(page.locator("#open-data-staff-preview")).toBeVisible();
  await expect(page.locator(".sr-only[role='status']")).toHaveText(
    "Staff preview ready",
  );

  const published = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith("/publish") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  expect((await published).status()).toBe(200);
  await expectStatus(page, "Dataset published");

  const publicPage = await context.newPage();
  await publicPage.goto(`${ALPHA.origin}/open-data?q=harbour-survey`);
  const publicTitle = publicPage.getByRole("link", {
    name: "Alderbank harbour survey",
    exact: true,
  });
  await expect(publicTitle).toBeVisible();
  await publicTitle.click();
  await expect(publicPage).toHaveURL(
    `${ALPHA.origin}/open-data/datasets/harbour-survey`,
  );
  await expect(
    publicPage.getByRole("heading", {
      name: "Alderbank harbour survey",
      level: 2,
    }),
  ).toBeVisible();
  await expect(
    publicPage.getByText("Spatial coverage", { exact: true }),
  ).toBeVisible();
  await expect(
    publicPage.getByText("-8.7, 41.1, -8.5, 41.3", { exact: true }),
  ).toBeVisible();
  await expect(publicPage.getByText("staff@alderbank.test")).toHaveCount(0);
  await publicPage.close();

  await form.getByLabel("Title").fill("Alderbank harbour survey updated");
  const updated = page.waitForResponse(
    (response) =>
      /\/api\/open-data\/datasets\/[0-9a-f-]+$/.test(new URL(response.url()).pathname) &&
      response.request().method() === "PATCH",
  );
  await form.getByRole("button", { name: "Save dataset" }).click();
  expect((await updated).status()).toBe(200);
  await expectStatus(page, "Dataset saved");

  const updatedPublic = await context.newPage();
  await updatedPublic.goto(
    `${ALPHA.origin}/open-data/datasets/harbour-survey`,
  );
  await expect(
    updatedPublic.getByRole("heading", {
      name: "Alderbank harbour survey updated",
      level: 2,
    }),
  ).toBeVisible();
  await updatedPublic.close();

  const withdrawn = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith("/withdraw") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  expect((await withdrawn).status()).toBe(200);
  await expectStatus(page, "Dataset withdrawn");

  const withdrawnPublic = await context.newPage();
  await withdrawnPublic.goto(
    `${ALPHA.origin}/open-data/datasets/harbour-survey`,
  );
  await expect(
    withdrawnPublic.getByRole("heading", { name: "Dataset not found" }),
  ).toBeVisible();
  await withdrawnPublic.close();
});

test("overlapping slugs and publication states never cross tenants", async ({
  page,
}) => {
  await page.goto(`${ALPHA.origin}/open-data/datasets/shared-roads`);
  await expect(
    page.getByRole("heading", { name: "Alderbank shared roads", level: 2 }),
  ).toBeVisible();
  await expect(page.getByText("Brookhaven unpublished roads")).toHaveCount(0);

  await page.goto(`${BETA.origin}/open-data/datasets/shared-roads`);
  await expect(
    page.getByRole("heading", { name: "Dataset not found" }),
  ).toBeVisible();
  await expect(page.getByText("Alderbank shared roads")).toHaveCount(0);
  expect(
    (
      await page.request.get(
        `${BETA.origin}/api/public/open-data/datasets/shared-roads`,
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await page.request.get(
        `${ALPHA.origin}/api/public/open-data/datasets/brookhaven-open-parks`,
      )
    ).status(),
  ).toBe(404);

  await page.goto(`${BETA.origin}/open-data`);
  await expect(page.getByText("Brookhaven open parks")).toBeVisible();
  await expect(page.getByText("Alderbank shared roads")).toHaveCount(0);
  await openStaff(page, BETA, BETA.adminEmail);
  await expect(
    page.getByText("Brookhaven unpublished roads", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Alderbank shared roads")).toHaveCount(0);
});

test("public discovery filters, paginates and announces results", async ({
  page,
}) => {
  await page.goto(
    `${ALPHA.origin}/open-data?category=transport&limit=1&offset=0`,
  );
  const list = page.getByRole("list", { name: "Datasets" });
  await expect(list.getByRole("link", { name: "Alderbank bus stops" })).toBeVisible();
  await expect(list.getByRole("link", { name: "Alderbank cycling routes" })).toHaveCount(0);
  await expect(page.getByText("2 datasets", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Page 1 / 2", { exact: true })).toBeVisible();

  const search = page.getByRole("search");
  const controls = [
    search.getByLabel("Search datasets"),
    search.getByLabel("Category"),
    search.getByLabel("Keyword"),
    search.getByRole("button", { name: "Search", exact: true }),
    search.getByRole("button", { name: "Clear filters" }),
    page.getByRole("link", { name: "Next", exact: true }),
  ];
  for (const control of controls) {
    await control.focus();
    await expectVisibleFocus(page);
  }

  await page.getByRole("link", { name: "Next", exact: true }).click();
  await expect(list.getByRole("link", { name: "Alderbank cycling routes" })).toBeVisible();
  await expect(page.getByText("Page 2 / 2", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/offset=1/);

  const input = search.getByLabel("Search datasets");
  await input.fill("cycling");
  await search.getByLabel("Category").fill("transport");
  await search.getByLabel("Keyword").fill("cycling");
  const filtered = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/public/open-data/datasets" &&
      response.request().method() === "GET",
  );
  await input.press("Enter");
  expect((await filtered).status()).toBe(200);
  await expect(list.getByRole("link", { name: "Alderbank cycling routes" })).toBeVisible();
  await expect(list.getByRole("link", { name: "Alderbank bus stops" })).toHaveCount(0);
  await expect(page.locator(".sr-only[role='status']")).toHaveText("1 datasets");

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("4 datasets", { exact: true }).first()).toBeVisible();
});

test("public detail exposes spatial metadata and working API resources", async ({
  page,
}) => {
  await page.goto(`${ALPHA.origin}/open-data/datasets/shared-roads`);
  const detail = page.locator("#open-data-dataset");
  await expect(detail.getByText("Spatial coverage", { exact: true })).toBeVisible();
  await expect(detail.getByText("-8.7, 41.1, -8.5, 41.3", { exact: true })).toBeVisible();
  await expect(detail.getByText("staff@alderbank.test")).toHaveCount(0);
  await expect(detail.getByText("Fictitious municipal survey")).toHaveCount(0);

  const dcatLink = detail.getByRole("link", { name: "DCAT dataset" });
  const collectionLink = detail.getByRole("link", { name: "OGC collection" });
  const itemsLink = detail.getByRole("link", { name: "OGC API items" });
  const downloadLink = detail.getByRole("link", { name: "Download GeoJSON" });
  await expect(dcatLink).toHaveAttribute(
    "href",
    "/api/public/open-data/dcat/datasets/shared-roads",
  );
  await expect(collectionLink).toHaveAttribute(
    "href",
    "/api/public/open-data/ogc/collections/shared-roads",
  );
  await expect(itemsLink).toHaveAttribute(
    "href",
    "/api/public/open-data/ogc/collections/shared-roads/items",
  );
  await expect(downloadLink).toHaveAttribute(
    "href",
    "/api/public/open-data/datasets/shared-roads/download",
  );

  const datasetResponse = await page.request.get(
    `${ALPHA.origin}/api/public/open-data/datasets/shared-roads`,
  );
  expect(datasetResponse.status()).toBe(200);
  const dataset = await datasetResponse.json();
  expect(dataset).toMatchObject({ slug: "shared-roads", title: "Alderbank shared roads" });
  expect(dataset).not.toHaveProperty("contact");
  expect(dataset).not.toHaveProperty("tenantId");
  expect(dataset).not.toHaveProperty("provenance");

  const dcatResponse = await page.request.get(`${ALPHA.origin}${await dcatLink.getAttribute("href")}`);
  expect(dcatResponse.status()).toBe(200);
  const dcat = await dcatResponse.json();
  expect(dcat).toMatchObject({
    "@type": "dcat:Dataset",
    "dct:title": "Alderbank shared roads",
  });

  const collectionResponse = await page.request.get(
    `${ALPHA.origin}${await collectionLink.getAttribute("href")}`,
  );
  expect(collectionResponse.status()).toBe(200);
  expect(await collectionResponse.json()).toMatchObject({
    id: "shared-roads",
    title: "Alderbank shared roads",
  });

  const itemsResponse = await page.request.get(
    `${ALPHA.origin}${await itemsLink.getAttribute("href")}`,
  );
  expect(itemsResponse.status()).toBe(200);
  const items = await itemsResponse.json();
  expect(items).toMatchObject({ type: "FeatureCollection", numberReturned: 1 });
  expect(items.features[0].properties).toEqual({
    name: "Fictitious route 1",
    length_m: 1,
  });
  expect(items.features[0].properties).not.toHaveProperty("private_note");

  const downloadResponse = await page.request.get(
    `${ALPHA.origin}${await downloadLink.getAttribute("href")}`,
  );
  expect(downloadResponse.status()).toBe(200);
  expect(downloadResponse.headers()["content-disposition"]).toContain(
    "shared-roads.geojson",
  );
  const download = await downloadResponse.json();
  expect(download).toMatchObject({ type: "FeatureCollection" });
  expect(download.features).toHaveLength(1);
  expect(download.features[0].properties).not.toHaveProperty("private_note");
});

test("queued export id, status URL and Location agree through the web proxy", async ({
  page,
}) => {
  const response = await page.request.get(
    `${ALPHA.origin}/api/public/open-data/datasets/alderbank-export/download`,
  );
  expect(response.status()).toBe(202);
  const queued = await response.json();
  const location = response.headers().location;
  expect(location).toBeTruthy();
  expect(queued.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(new URL(location!).pathname).toBe(
    `/api/public/open-data/exports/${queued.id}`,
  );
  expect(queued.statusUrl).toBe(location);

  const status = await page.request.get(location!);
  expect(status.status()).toBe(200);
  const state = await status.json();
  expect(state.id).toBe(queued.id);
  expect(state).not.toHaveProperty("tenantId");
  expect(state).not.toHaveProperty("datasetId");
  expect(state).not.toHaveProperty("storageKey");
});

test("invalid queries, empty results and upstream failures have distinct states", async ({
  page,
}) => {
  await page.goto(`${ALPHA.origin}/open-data?limit=101`);
  const invalidQueryAlert = page
    .getByRole("alert")
    .filter({
      hasText: "Check the dataset metadata, coverage values and catalogue filters.",
    });
  await expect(invalidQueryAlert).toBeVisible();
  await expect(
    invalidQueryAlert.getByRole("button", { name: "Clear filters" }),
  ).toBeVisible();
  await expect(page.getByText("Catalogue unavailable")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Datasets" })).toHaveCount(0);

  await page.goto(`${ALPHA.origin}/open-data?q=no-such-dataset`);
  await expect(
    page.getByText("No datasets found", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("No published datasets match these filters."),
  ).toBeVisible();

  await page.route("**/api/public/open-data/datasets**", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "upstream_error" } }),
    }),
  );
  await page.getByLabel("Search datasets").fill("cycling");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Catalogue unavailable" }),
  ).toBeVisible();
  await page.unroute("**/api/public/open-data/datasets**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("link", { name: "Alderbank cycling routes" }),
  ).toBeVisible();
});

test("staff editor has semantic fields and visible keyboard focus", async ({
  page,
}) => {
  await openStaff(page);
  await page.getByRole("button", { name: "Create dataset" }).click();
  const form = editorForm(page);
  await expect(form.getByLabel("Title")).toBeVisible();
  await expect(form.getByLabel("Slug")).toBeVisible();
  await expect(form.getByRole("group", { name: "Spatial coverage" })).toBeVisible();
  await expect(form.getByRole("group", { name: "Temporal coverage" })).toBeVisible();
  await form.getByLabel("Title").focus();
  await expectVisibleFocus(page);
});

test("viewer gets read-only staff metadata and permission-denied API responses", async ({
  page,
}) => {
  await openStaff(page, ALPHA, ALPHA.viewerEmail);
  await expect(page.getByText("Read-only access", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create dataset" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save dataset" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toHaveCount(0);
  await expect(page.locator("#open-data-staff-record")).toBeVisible();

  const denied = await page.evaluate(async (layerId) => {
    const response = await fetch("/api/open-data/datasets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug: "permission-probe",
        title: "Permission probe",
        layerId,
        keywords: [],
        categories: [],
        publisher: null,
        contact: null,
        spatialCoverage: null,
        temporalCoverage: null,
        licence: "CC-BY-4.0",
        updateFrequency: "weekly",
        formats: ["geojson"],
        format: "geojson",
        publicationDate: null,
        modificationDate: null,
        provenance: null,
        allowedProperties: [],
      }),
    });
    return { status: response.status, body: await response.json() };
  }, ALPHA.lifecycleLayerId);
  expect(denied.status).toBe(403);
  expect(denied.body).toHaveProperty("error");

  await page.route("**/api/open-data/datasets/**", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "permission_denied" } }),
    }),
  );
  await page.getByRole("button", { name: /Select dataset/ }).first().click();
  await expect(
    page.getByRole("alert").filter({
      hasText: "You do not have permission to change datasets.",
    }),
  ).toBeVisible();
});

test("public and staff layouts pass axe and visual regression at both sizes", async ({
  page,
}) => {
  await resetOpenDataJourneyFixtures();
  await page.goto(
    `${ALPHA.origin}/open-data?category=transport&limit=1&offset=0`,
  );
  await expect(page.getByText("Alderbank bus stops")).toBeVisible();
  await expectNoSeriousViolations(page);
  await settle(page);
  await expect(page).toHaveScreenshot("open-data-public-desktop.png", {
    fullPage: true,
    maxDiffPixelRatio: 0.01,
    animations: "disabled",
    mask: [page.locator("time"), page.locator(".dot")],
  });
  await page.setViewportSize(mobile);
  await expectNoHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await settle(page);
  await expect(page).toHaveScreenshot("open-data-public-mobile.png", {
    fullPage: true,
    maxDiffPixelRatio: 0.01,
    animations: "disabled",
    mask: [page.locator("time"), page.locator(".dot")],
  });

  await openStaff(page);
  await page.getByRole("button", { name: "Create dataset" }).click();
  await expect(editorForm(page)).toBeVisible();
  await expectNoSeriousViolations(page);
  await page.setViewportSize(desktop);
  await settle(page);
  await expect(page).toHaveScreenshot("open-data-staff-desktop.png", {
    fullPage: true,
    maxDiffPixelRatio: 0.01,
    animations: "disabled",
    mask: [page.locator("time"), page.locator(".dot")],
  });
  await page.setViewportSize(mobile);
  await expectNoHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await settle(page);
  await expect(page).toHaveScreenshot("open-data-staff-mobile.png", {
    fullPage: true,
    maxDiffPixelRatio: 0.01,
    animations: "disabled",
    mask: [page.locator("time"), page.locator(".dot")],
  });
});

test("the public catalogue uses the Portuguese catalog", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "civitas_locale", value: "pt-PT", url: ALPHA.origin },
  ]);
  await page.goto(`${ALPHA.origin}/open-data`);
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(
    page.getByRole("heading", { name: "Catálogo de dados abertos", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("Pesquisar conjuntos de dados")).toBeVisible();
});
