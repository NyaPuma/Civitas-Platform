/**
 * Territorial analysis lifecycle against the real local stack (web, identity,
 * geospatial, worker, realtime, PostgreSQL/PostGIS, Redis, NATS).
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 * The suite seeds and removes its own tenant fixtures.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

const RUN = randomUUID().slice(0, 8);
const LAYER_SLUG = `e2e-territorial-${RUN}`;
const RISK_NAME = `E2E flood zone ${RUN}`;
const TITLE_PREFIX = `E2E site ${RUN}`;
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

const SQUARE = {
  type: "Polygon",
  coordinates: [
    [
      [-8.610207485, 41.14958537],
      [-8.610214012, 41.150485779],
      [-8.609022777, 41.150490706],
      [-8.609016266, 41.149590298],
      [-8.610207485, 41.14958537],
    ],
  ],
};

let db: pg.Client;
let tenantId = "";
let userId = "";

async function tenantSql(sql: string, values: unknown[] = []): Promise<pg.QueryResult> {
  await db.query("BEGIN");
  try {
    await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await db.query(sql, values);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

async function uiLogin(page: Page, email: string, host: string) {
  await page.goto(`http://${host}:3000/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`http://${host}:3000/workspace`);
}

test.describe.configure({ mode: "serial" });

test.describe("territorial analysis lifecycle", () => {
  test.beforeAll(async () => {
    db = new pg.Client({
      connectionString: process.env.GEOSPATIAL_MIGRATION_URL,
    });
    await db.connect();
    const login = await fetch("http://riverton.localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@riverton.test", password: PASSWORD }),
    });
    expect(login.ok).toBe(true);
    const session = (await login.json()) as { id: string; tenantId: string };
    tenantId = session.tenantId;
    userId = session.id;
    await tenantSql(
      `INSERT INTO layers (tenant_id, slug, name, category, created_by)
       VALUES ($1, $2, 'E2E zoning', 'territorial', $3)`,
      [tenantId, LAYER_SLUG, userId],
    );
    const layer = await tenantSql("SELECT id FROM layers WHERE slug = $1", [LAYER_SLUG]);
    const layerId = (layer.rows[0] as { id: string }).id;
    const job = await tenantSql(
      `INSERT INTO import_jobs
         (tenant_id, layer_id, source_name, spool_path, checksum_sha256, bytes, created_by, status)
       VALUES ($1, $2, 'e2e.geojson', '/dev/null', 'e2e', 0, $3, 'completed') RETURNING id`,
      [tenantId, layerId, userId],
    );
    const jobId = (job.rows[0] as { id: string }).id;
    for (const [xmin, xmax] of [
      [-40050, -40000],
      [-40000, -39950],
    ] as const) {
      await tenantSql(
        `INSERT INTO layer_features
           (tenant_id, layer_id, import_job_id, geometry, properties)
         VALUES ($1, $2, $3,
                 ST_Transform(ST_SetSRID(ST_MakeEnvelope($4, 164600, $5, 164700, 3763), 3763), 4326),
                 jsonb_build_object('name', $6::text))`,
        [tenantId, layerId, jobId, xmin, xmax, xmin === -40050 ? "Urban core" : "Green corridor"],
      );
    }
    await tenantSql(
      `INSERT INTO risks
         (tenant_id, name, category, probability, severity, exposure, status, geometry, created_by)
       VALUES ($1, $2, 'flood', 5, 4, 4, 'published',
               ST_Transform(ST_SetSRID(ST_MakeEnvelope(-40050, 164600, -39950, 164700, 3763), 3763), 4326), $3)`,
      [tenantId, RISK_NAME, userId],
    );
  });

  test.afterAll(async () => {
    if (tenantId) {
      await tenantSql("DELETE FROM territorial_assessments WHERE title LIKE $1", [
        `${TITLE_PREFIX}%`,
      ]);
      await tenantSql("DELETE FROM risks WHERE name = $1", [RISK_NAME]);
      await tenantSql("DELETE FROM layers WHERE slug = $1", [LAYER_SLUG]);
    }
    await db?.end();
  });

  async function openTerritorial(page: Page) {
    await uiLogin(page, "admin@riverton.test", "riverton.localhost");
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Territorial" })
      .click();
    const map = page.getByRole("application", {
      name: /Interactive map for drawing/,
    });
    await expect(map).toBeVisible();
    // MapLibre attaches its click handler asynchronously and only accepts
    // interaction after "load"; clicks before that are silently dropped.
    // The first dev-mode compile of the map chunk can take a while.
    await expect(map).toHaveAttribute("data-map-ready", "true", {
      timeout: 60_000,
    });
    return map;
  }

  test("draws a polygon on the map and edits the draft", async ({ page }) => {
    const map = await openTerritorial(page);
    const canvas = map.locator("canvas");
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    if (!box) throw new Error("map canvas has no box");
    const click = (dx: number, dy: number) =>
      page.mouse.click(
        box.x + box.width / 2 + dx,
        box.y + box.height / 2 + dy,
      );

    await click(0, 0);
    await expect(page.getByText("1 point(s) placed")).toBeVisible();
    await click(30, 20);
    await expect(page.getByText("2 point(s) placed")).toBeVisible();
    await click(-20, 30);
    await expect(page.getByText("3 point(s) placed")).toBeVisible();

    await page.getByRole("button", { name: "Undo point" }).click();
    await expect(page.getByText("2 point(s) placed")).toBeVisible();
    await page.getByRole("button", { name: "Clear draft" }).click();
    await expect(
      page.getByText(
        "Click the map to place polygon points, or paste GeoJSON below.",
      ),
    ).toBeVisible();
  });

  test("submits, processes, reviews and reconciles in a second tab", async ({ page, context }) => {
    await openTerritorial(page);

    await page.getByText("Paste GeoJSON geometry").click();
    await page
      .getByLabel(/GeoJSON Polygon or MultiPolygon geometry/)
      .fill(JSON.stringify(SQUARE));
    await page.getByRole("button", { name: "Use GeoJSON" }).click();
    await expect(page.getByText("Draft geometry ready to submit.")).toBeVisible();
    await page.getByLabel("Title").fill(`${TITLE_PREFIX} riverside`);

    const post = page.waitForResponse(
      (response) =>
        response.url().includes("/api/territorial-assessments") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Submit for analysis" }).click();
    expect((await post).status()).toBe(202);

    await expect(
      page.getByRole("heading", { name: `${TITLE_PREFIX} riverside` }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark reviewed" })).toBeVisible();
    const detail = page.locator("section.card").last();
    await expect(detail.getByText("E -40,000 · N 164,650")).toBeVisible();
    const layerTable = detail.locator("table").first();
    await expect(
      layerTable.getByRole("row", { name: /Urban core/ }),
    ).toContainText("50.00%");
    await expect(detail.locator("table").nth(1).getByText(RISK_NAME)).toBeVisible();

    const reference = (await detail.locator("p.eyebrow").innerText()).trim();

    await page.getByRole("button", { name: "Mark reviewed" }).click();
    await expect(page.locator("section.card").last().getByText("Reviewed").first()).toBeVisible();

    const second = await context.newPage();
    await second.goto("http://riverton.localhost:3000/territorial");
    await second.getByRole("button", { name: reference }).click();
    await expect(second.getByRole("button", { name: "Archive" })).toBeVisible();
    await page.bringToFront();
    await page.getByLabel("Review notes").fill(`Live note ${RUN}`);
    await page.getByRole("button", { name: "Save notes" }).click();
    await expect(second.getByText(`Notes: Live note ${RUN}`)).toBeVisible();

    // A missed realtime event is reconciled by reloading through the API.
    await page.getByLabel("Review notes").fill(`Missed event note ${RUN}`);
    await page.getByRole("button", { name: "Save notes" }).click();
    await expect(page.getByText(`Notes: Missed event note ${RUN}`)).toBeVisible();
    await second.reload();
    await second.getByRole("button", { name: reference }).click();
    await expect(second.getByText(`Notes: Missed event note ${RUN}`)).toBeVisible();
    await second.close();
    expect(context.pages().length).toBeGreaterThan(0);
  });

  test("failed analysis shows a bounded error and can be retried", async ({ page }) => {
    await uiLogin(page, "admin@riverton.test", "riverton.localhost");
    await page.goto("http://riverton.localhost:3000/territorial");
    const created = await page.evaluate(async (geometry) => {
      const response = await fetch("/api/territorial-assessments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: `E2E site ${crypto.randomUUID().slice(0, 8)} retry`, geometry }),
      });
      return { status: response.status, body: await response.json() };
    }, SQUARE);
    expect(created.status).toBe(202);
    const { id, reference } = created.body as { id: string; reference: string };
    await tenantSql(
      `UPDATE territorial_assessments
       SET analysis_status='failed', analysis_error='Analysis timed out',
           analysis_lease_token=NULL, analysis_lease_until=NULL
       WHERE id=$1`,
      [id],
    );
    await tenantSql(
      "DELETE FROM territorial_analysis_queue WHERE assessment_id=$1",
      [id],
    );
    await page.reload();
    await page.getByRole("button", { name: reference }).click();
    const detail = page.locator("section.card").last();
    await expect(detail.getByRole("button", { name: "Retry analysis" })).toBeVisible();
    await expect(detail.getByText("Analysis timed out")).toBeVisible();
    await detail.getByRole("button", { name: "Retry analysis" }).click();
    await expect(detail.getByRole("button", { name: "Mark reviewed" })).toBeVisible();
    await expect(detail.getByText("Analysis timed out")).toHaveCount(0);
  });

  test("viewer is read-only and tenants cannot read each other", async ({ page, browser }) => {
    await uiLogin(page, "viewer@riverton.test", "riverton.localhost");
    await page.goto("http://riverton.localhost:3000/territorial");
    await expect(
      page.getByText("You have read-only access to territorial assessments."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Submit for analysis" })).toHaveCount(0);

    const north = await browser.newContext();
    const northPage = await north.newPage();
    await uiLogin(northPage, "admin@northport.test", "northport.localhost");
    await northPage.goto("http://northport.localhost:3000/territorial");
    await expect(northPage.getByText("No territorial assessments yet.")).toBeVisible();
    const crossStatus = await northPage.evaluate(async () => {
      const list = await (
        await fetch("/api/territorial-assessments", { cache: "no-store" })
      ).json();
      if (list.items.length > 0) return 200;
      return (await fetch(`/api/territorial-assessments/${crypto.randomUUID()}`, {
        cache: "no-store",
      })).status;
    });
    expect(crossStatus).toBe(404);
    await north.close();
  });

  test("mobile layout keeps controls accessible", async ({ page }) => {
    await uiLogin(page, "admin@riverton.test", "riverton.localhost");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("http://riverton.localhost:3000/territorial");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(page.getByRole("button", { name: "Refresh list" })).toBeVisible();
    await expect(page.getByRole("application")).toBeVisible();
  });
});
