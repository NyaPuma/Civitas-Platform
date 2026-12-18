# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: territorial.spec.ts >> territorial analysis lifecycle >> submits, processes, reviews and reconciles in a second tab
- Location: e2e/territorial.spec.ts:120:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('3 point(s) placed')
Expected: visible
Timeout: 30000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('3 point(s) placed') with timeout 30000ms
  - waiting for getByText('3 point(s) placed')

```

```yaml
- alert: Riverton
- main:
  - paragraph: Territorial intelligence
  - heading "Riverton" [level=1]
  - navigation:
    - link "Dashboard":
      - /url: /
    - link "Operational map":
      - /url: /map
  - heading "Territorial assessments" [level=2]
  - paragraph: Draw a site or paste a GeoJSON polygon to measure it in the official projection and list overlaps with municipal layers and risks.
  - text: tenant admin Live assessment updates
  - button "Refresh list"
  - application "Interactive map for drawing a territorial assessment polygon.":
    - region "Map"
    - button "Zoom in"
    - button "Zoom out"
    - button "Drag to rotate map, click to reset north"
    - text: 50 km
  - button "Finish polygon" [disabled]
  - button "Undo point" [disabled]
  - button "Clear draft"
  - text: Click the map to place polygon points, or paste GeoJSON below.
  - group: Paste GeoJSON geometry
  - heading "New assessment" [level=3]
  - text: Title
  - textbox "Title" [required]
  - text: Notes (optional)
  - textbox "Notes (optional)"
  - button "Submit for analysis"
  - region "Assessments":
    - heading "Assessments" [level=3]
    - paragraph: Tenant-scoped site analyses. Results are snapshots of the layers and risks at the time of analysis.
    - text: "0"
    - paragraph: No territorial assessments yet.
```

# Test source

```ts
  33  | let userId = "";
  34  | 
  35  | async function tenantSql(sql: string, values: unknown[] = []): Promise<pg.QueryResult> {
  36  |   await db.query("BEGIN");
  37  |   try {
  38  |     await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
  39  |     const result = await db.query(sql, values);
  40  |     await db.query("COMMIT");
  41  |     return result;
  42  |   } catch (error) {
  43  |     await db.query("ROLLBACK");
  44  |     throw error;
  45  |   }
  46  | }
  47  | 
  48  | async function uiLogin(page: Page, email: string, host: string) {
  49  |   await page.goto(`http://${host}:3000/login`);
  50  |   await page.getByLabel("Email").fill(email);
  51  |   await page.getByLabel("Password").fill(PASSWORD!);
  52  |   await page.getByRole("button", { name: "Sign in" }).click();
  53  |   await page.waitForURL(`http://${host}:3000/`);
  54  | }
  55  | 
  56  | test.describe.configure({ mode: "serial" });
  57  | 
  58  | test.describe("territorial analysis lifecycle", () => {
  59  |   test.beforeAll(async () => {
  60  |     db = new pg.Client({
  61  |       connectionString: process.env.GEOSPATIAL_MIGRATION_URL,
  62  |     });
  63  |     await db.connect();
  64  |     const login = await fetch("http://riverton.localhost:3000/api/auth/login", {
  65  |       method: "POST",
  66  |       headers: { "content-type": "application/json" },
  67  |       body: JSON.stringify({ email: "admin@riverton.test", password: PASSWORD }),
  68  |     });
  69  |     expect(login.ok).toBe(true);
  70  |     const session = (await login.json()) as { id: string; tenantId: string };
  71  |     tenantId = session.tenantId;
  72  |     userId = session.id;
  73  |     await tenantSql(
  74  |       `INSERT INTO layers (tenant_id, slug, name, category, created_by)
  75  |        VALUES ($1, $2, 'E2E zoning', 'territorial', $3)`,
  76  |       [tenantId, LAYER_SLUG, userId],
  77  |     );
  78  |     const layer = await tenantSql("SELECT id FROM layers WHERE slug = $1", [LAYER_SLUG]);
  79  |     const layerId = (layer.rows[0] as { id: string }).id;
  80  |     const job = await tenantSql(
  81  |       `INSERT INTO import_jobs
  82  |          (tenant_id, layer_id, source_name, spool_path, checksum_sha256, bytes, created_by, status)
  83  |        VALUES ($1, $2, 'e2e.geojson', '/dev/null', 'e2e', 0, $3, 'completed') RETURNING id`,
  84  |       [tenantId, layerId, userId],
  85  |     );
  86  |     const jobId = (job.rows[0] as { id: string }).id;
  87  |     for (const [xmin, xmax] of [
  88  |       [-40050, -40000],
  89  |       [-40000, -39950],
  90  |     ] as const) {
  91  |       await tenantSql(
  92  |         `INSERT INTO layer_features
  93  |            (tenant_id, layer_id, import_job_id, geometry, properties)
  94  |          VALUES ($1, $2, $3,
  95  |                  ST_Transform(ST_SetSRID(ST_MakeEnvelope($4, 164600, $5, 164700, 3763), 3763), 4326),
  96  |                  jsonb_build_object('name', $6::text))`,
  97  |         [tenantId, layerId, jobId, xmin, xmax, xmin === -40050 ? "Urban core" : "Green corridor"],
  98  |       );
  99  |     }
  100 |     await tenantSql(
  101 |       `INSERT INTO risks
  102 |          (tenant_id, name, category, probability, severity, exposure, status, geometry, created_by)
  103 |        VALUES ($1, $2, 'flood', 5, 4, 4, 'published',
  104 |                ST_Transform(ST_SetSRID(ST_MakeEnvelope(-40050, 164600, -39950, 164700, 3763), 3763), 4326), $3)`,
  105 |       [tenantId, RISK_NAME, userId],
  106 |     );
  107 |   });
  108 | 
  109 |   test.afterAll(async () => {
  110 |     if (tenantId) {
  111 |       await tenantSql("DELETE FROM territorial_assessments WHERE title LIKE $1", [
  112 |         `${TITLE_PREFIX}%`,
  113 |       ]);
  114 |       await tenantSql("DELETE FROM risks WHERE name = $1", [RISK_NAME]);
  115 |       await tenantSql("DELETE FROM layers WHERE slug = $1", [LAYER_SLUG]);
  116 |     }
  117 |     await db?.end();
  118 |   });
  119 | 
  120 |   test("submits, processes, reviews and reconciles in a second tab", async ({ page, context }) => {
  121 |     await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  122 |     await page.getByRole("link", { name: "Territorial" }).click();
  123 | 
  124 |     const map = page.getByRole("application", {
  125 |       name: /Interactive map for drawing/,
  126 |     });
  127 |     await expect(map).toBeVisible();
  128 |     const box = await map.boundingBox();
  129 |     if (!box) throw new Error("map has no box");
  130 |     await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  131 |     await page.mouse.click(box.x + box.width / 2 + 30, box.y + box.height / 2 + 20);
  132 |     await page.mouse.click(box.x + box.width / 2 - 20, box.y + box.height / 2 + 30);
> 133 |     await expect(page.getByText("3 point(s) placed")).toBeVisible();
      |                                                       ^ Error: expect(locator).toBeVisible() failed
  134 |     await page.getByRole("button", { name: "Undo point" }).click();
  135 |     await expect(page.getByText("2 point(s) placed")).toBeVisible();
  136 |     await page.getByRole("button", { name: "Clear draft" }).click();
  137 | 
  138 |     await page.getByText("Paste GeoJSON geometry").click();
  139 |     await page
  140 |       .getByLabel(/GeoJSON Polygon or MultiPolygon geometry/)
  141 |       .fill(JSON.stringify(SQUARE));
  142 |     await page.getByRole("button", { name: "Use GeoJSON" }).click();
  143 |     await expect(page.getByText("Draft geometry ready to submit.")).toBeVisible();
  144 |     await page.getByLabel("Title").fill(`${TITLE_PREFIX} riverside`);
  145 | 
  146 |     const post = page.waitForResponse(
  147 |       (response) =>
  148 |         response.url().includes("/api/territorial-assessments") &&
  149 |         response.request().method() === "POST",
  150 |     );
  151 |     await page.getByRole("button", { name: "Submit for analysis" }).click();
  152 |     expect((await post).status()).toBe(202);
  153 | 
  154 |     await expect(
  155 |       page.getByRole("heading", { name: `${TITLE_PREFIX} riverside` }),
  156 |     ).toBeVisible();
  157 |     await expect(page.getByRole("button", { name: "Mark reviewed" })).toBeVisible();
  158 |     const detail = page.locator("section.card").last();
  159 |     await expect(detail.getByText("E -40,000 · N 164,650")).toBeVisible();
  160 |     await expect(detail.locator("table").first().getByText("Urban core")).toBeVisible();
  161 |     await expect(detail.locator("table").first().getByText("50.00%")).toBeVisible();
  162 |     await expect(detail.locator("table").nth(1).getByText(RISK_NAME)).toBeVisible();
  163 | 
  164 |     const reference = (await detail.locator("p.eyebrow").innerText()).trim();
  165 | 
  166 |     await page.getByRole("button", { name: "Mark reviewed" }).click();
  167 |     await expect(page.locator("section.card").last().getByText("Reviewed").first()).toBeVisible();
  168 | 
  169 |     const second = await context.newPage();
  170 |     await second.goto("http://riverton.localhost:3000/territorial");
  171 |     await second.getByRole("button", { name: reference }).click();
  172 |     await expect(second.getByRole("button", { name: "Archive" })).toBeVisible();
  173 |     await page.bringToFront();
  174 |     await page.getByLabel("Review notes").fill(`Live note ${RUN}`);
  175 |     await page.getByRole("button", { name: "Save notes" }).click();
  176 |     await expect(second.getByText(`Notes: Live note ${RUN}`)).toBeVisible();
  177 | 
  178 |     // A missed realtime event is reconciled by reloading through the API.
  179 |     await page.getByLabel("Review notes").fill(`Missed event note ${RUN}`);
  180 |     await page.getByRole("button", { name: "Save notes" }).click();
  181 |     await expect(page.getByText(`Notes: Missed event note ${RUN}`)).toBeVisible();
  182 |     await second.reload();
  183 |     await second.getByRole("button", { name: reference }).click();
  184 |     await expect(second.getByText(`Notes: Missed event note ${RUN}`)).toBeVisible();
  185 |     await second.close();
  186 |     expect(context.pages().length).toBeGreaterThan(0);
  187 |   });
  188 | 
  189 |   test("failed analysis shows a bounded error and can be retried", async ({ page }) => {
  190 |     await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  191 |     await page.goto("http://riverton.localhost:3000/territorial");
  192 |     const created = await page.evaluate(async (geometry) => {
  193 |       const response = await fetch("/api/territorial-assessments", {
  194 |         method: "POST",
  195 |         headers: { "content-type": "application/json" },
  196 |         body: JSON.stringify({ title: `E2E site ${crypto.randomUUID().slice(0, 8)} retry`, geometry }),
  197 |       });
  198 |       return { status: response.status, body: await response.json() };
  199 |     }, SQUARE);
  200 |     expect(created.status).toBe(202);
  201 |     const { id, reference } = created.body as { id: string; reference: string };
  202 |     await tenantSql(
  203 |       `UPDATE territorial_assessments
  204 |        SET analysis_status='failed', analysis_error='Analysis timed out',
  205 |            analysis_lease_token=NULL, analysis_lease_until=NULL
  206 |        WHERE id=$1`,
  207 |       [id],
  208 |     );
  209 |     await tenantSql(
  210 |       "DELETE FROM territorial_analysis_queue WHERE assessment_id=$1",
  211 |       [id],
  212 |     );
  213 |     await page.reload();
  214 |     await page.getByRole("button", { name: reference }).click();
  215 |     const detail = page.locator("section.card").last();
  216 |     await expect(detail.getByRole("button", { name: "Retry analysis" })).toBeVisible();
  217 |     await expect(detail.getByText("Analysis timed out")).toBeVisible();
  218 |     await detail.getByRole("button", { name: "Retry analysis" }).click();
  219 |     await expect(detail.getByRole("button", { name: "Mark reviewed" })).toBeVisible();
  220 |     await expect(detail.getByText("Analysis timed out")).toHaveCount(0);
  221 |   });
  222 | 
  223 |   test("viewer is read-only and tenants cannot read each other", async ({ page, browser }) => {
  224 |     await uiLogin(page, "viewer@riverton.test", "riverton.localhost");
  225 |     await page.goto("http://riverton.localhost:3000/territorial");
  226 |     await expect(
  227 |       page.getByText("You have read-only access to territorial assessments."),
  228 |     ).toBeVisible();
  229 |     await expect(page.getByRole("button", { name: "Submit for analysis" })).toHaveCount(0);
  230 | 
  231 |     const north = await browser.newContext();
  232 |     const northPage = await north.newPage();
  233 |     await uiLogin(northPage, "admin@northport.test", "northport.localhost");
```