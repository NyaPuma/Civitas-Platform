/**
 * Visual regression matrix against the real local stack (web, identity,
 * content, operations, geospatial, PostgreSQL, Redis, NATS).
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 *
 * Determinism: the suite signs in to a tenant it creates for the run
 * (`visual.localhost`), seeds fixed records with SQL and removes them
 * afterwards, so unrelated development or load-test data never reaches a
 * capture. `db:seed` only creates tenants and users. Baselines are committed
 * for Linux only (the CI platform).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { login } from "./auth";

const HOST = "visual.localhost";
const PLATFORM_HOST = "riverton.localhost";
const ADMIN = "visual@civitas.test";
const PLATFORM_ADMIN = "platform@civitas.test";

const TENANT_ID = "3f2b8c1d-4e5a-4b6c-8d7e-9f0a1b2c3d4e";
const USER_ID = "5a1c7e2f-8b9d-4c3e-a1f0-2d4b6c8e0a1b";
const INCIDENT_ID = "9f6b1c2d-3e4f-4a5b-8c7d-1e2f3a4b5c6d";
const RESOURCE_ID = "2c4d6e8f-0a1b-4c2d-9e3f-5a6b7c8d9e0f";
const CREATED_HISTORY_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const STATUS_HISTORY_ID = "6f7e8d9c-0b1a-4c3d-8e2f-9a0b1c2d3e4f";
const LEAD_NOTICE_ID = "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a";
const NOTICE_ID = "3e4f5a6b-7c8d-4e9f-a0b1-2c3d4e5f6a7b";

const desktop = { width: 1366, height: 900 };
const mobile = { width: 390, height: 844 };
const views: Array<[string, string, { width: number; height: number }]> = [
  ["portal", "/", desktop],
  ["portal-mobile", "/", mobile],
  ["login", "/login", desktop],
  ["workspace", "/workspace", desktop],
  ["workspace-mobile", "/workspace", mobile],
  ["incident", `/incidents/${INCIDENT_ID}`, desktop],
  ["map", "/map", desktop],
  ["territorial", "/territorial", desktop],
  ["settings", "/settings", desktop],
  ["platform", "/platform", desktop],
];
const liveViews = new Set(["workspace", "workspace-mobile", "map", "territorial"]);

let identity: pg.Client | undefined;
let content: pg.Client | undefined;
let operations: pg.Client | undefined;

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} missing`);
  return value;
}

async function connect(name: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: env(name) });
  await client.connect();
  return client;
}

/** Runs tenant-owned SQL under the tenant RLS setting (as the territorial spec does). */
async function tenantSql(
  client: pg.Client,
  sql: string,
  values: unknown[] = [],
): Promise<pg.QueryResult> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [TENANT_ID]);
    const result = await client.query(sql, values);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/** Removes the run's tenant, user and records; also heals a crashed earlier run. */
async function removeSeed(): Promise<void> {
  if (operations) {
    await tenantSql(operations, "DELETE FROM incidents WHERE tenant_id = $1", [TENANT_ID]);
    await tenantSql(operations, "DELETE FROM resources WHERE tenant_id = $1", [TENANT_ID]);
  }
  if (content) {
    await tenantSql(content, "DELETE FROM notices WHERE tenant_id = $1", [TENANT_ID]);
  }
  if (identity) {
    await identity.query("DELETE FROM tenants WHERE id = $1 OR slug = 'visual-regression'", [TENANT_ID]);
    await identity.query("DELETE FROM users WHERE id = $1 OR email = $2", [USER_ID, ADMIN]);
  }
}

async function seed(): Promise<void> {
  if (!identity || !content || !operations) throw new Error("database clients missing");
  await identity.query(
    "INSERT INTO tenants (id, slug, name) VALUES ($1, 'visual-regression', 'Larkspur')",
    [TENANT_ID],
  );
  await identity.query(
    "INSERT INTO tenant_domains (domain, tenant_id, is_primary) VALUES ($1, $2, true)",
    [HOST, TENANT_ID],
  );
  // The seeded users share one password hash; copying it keeps the fixture
  // password identical without reimplementing the scrypt format here.
  const user = await identity.query(
    `INSERT INTO users (id, email, password_hash, display_name)
     SELECT $1, $2, password_hash, 'Visual Administrator'
     FROM users WHERE email = 'admin@riverton.test'`,
    [USER_ID, ADMIN],
  );
  if (user.rowCount !== 1) {
    throw new Error("admin@riverton.test missing: cannot copy its password hash");
  }
  await identity.query(
    "INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'tenant_admin')",
    [TENANT_ID, USER_ID],
  );
  await identity.query("INSERT INTO tenant_branding (tenant_id) VALUES ($1)", [TENANT_ID]);
  await identity.query(
    `INSERT INTO tenant_profiles (tenant_id, emergency_phone, email, address, website)
     VALUES ($1, '+351 210 000 000', $2, '1 Test Square', 'https://civitas.example')`,
    [TENANT_ID, ADMIN],
  );

  await tenantSql(
    content,
    `INSERT INTO notices
       (id, tenant_id, title, body, severity, status, visibility, starts_at, published_at, created_by)
     VALUES
       ($1, $3, 'Riverside water maintenance',
        'Water supply in the riverside district is interrupted on Saturday between 09:00 and 14:00.',
        'warning', 'published', 'public', '2026-12-10T08:00:00Z', '2026-12-10T08:00:00Z', $4),
       ($2, $3, 'Mobile library schedule',
        'The mobile library visits the market square every Tuesday morning.',
        'info', 'published', 'public', '2026-12-12T08:00:00Z', '2026-12-12T08:00:00Z', $4)`,
    [LEAD_NOTICE_ID, NOTICE_ID, TENANT_ID, USER_ID],
  );

  await tenantSql(
    operations,
    `INSERT INTO resources
       (id, tenant_id, name, kind, category, status, quantity, location, created_by, created_at, updated_at)
     VALUES ($1, $2, 'Rescue boat', 'vehicle', 'Marine', 'available', 1, 'Harbour',
             $3, '2026-12-01T08:00:00Z', '2026-12-01T08:00:00Z')`,
    [RESOURCE_ID, TENANT_ID, USER_ID],
  );
  await tenantSql(
    operations,
    `INSERT INTO incidents
       (id, tenant_id, title, description, type, severity, status, location,
        version, occurred_at, created_by, created_at, updated_at)
     VALUES ($1, $2, 'Riverside walkway closed after storm',
             'Fallen trees block the walkway between the bridge and the boat house.',
             'flood', 'high', 'active', 'Riverside walkway',
             2, '2026-12-15T09:30:00Z', $3, '2026-12-15T09:35:00Z', '2026-12-15T10:05:00Z')`,
    [INCIDENT_ID, TENANT_ID, USER_ID],
  );
  await tenantSql(
    operations,
    `INSERT INTO incident_history
       (id, tenant_id, incident_id, action, from_status, to_status, actor_user_id, occurred_at)
     VALUES
       ($1, $3, $4, 'created', NULL, 'reported', $5, '2026-12-15T09:35:00Z'),
       ($2, $3, $4, 'status_changed', 'reported', 'active', $5, '2026-12-15T10:05:00Z')`,
    [CREATED_HISTORY_ID, STATUS_HISTORY_ID, TENANT_ID, INCIDENT_ID, USER_ID],
  );
}

/** A view's session, or null for the signed-out login page. */
function sessionFor(name: string): { host: string; email: string } | null {
  // /login redirects to /workspace while signed in, so it is captured signed out.
  if (name === "login") return null;
  // The platform board is gated to a platform administrator.
  if (name === "platform") return { host: PLATFORM_HOST, email: PLATFORM_ADMIN };
  return { host: HOST, email: ADMIN };
}

async function settle(page: Page): Promise<void> {
  // Framework chrome of the dev server only; absent from the production build
  // the CI baselines are compared against.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/** The connection state is text plus a dot; wait for the stable live state. */
async function waitForLive(page: Page): Promise<void> {
  // A page can carry more than one live feed (workspace: map + feed).
  await expect(page.locator(".feed-status .dot-live").first()).toBeVisible();
}

test.beforeAll(async () => {
  identity = await connect("IDENTITY_MIGRATION_URL");
  content = await connect("CONTENT_MIGRATION_URL");
  operations = await connect("OPERATIONS_MIGRATION_URL");
  await removeSeed();
  await seed();
});

test.afterAll(async () => {
  try {
    await removeSeed();
  } finally {
    await Promise.all([
      identity?.end(),
      content?.end(),
      operations?.end(),
    ]);
  }
});

test.describe("visual", () => {
  // Consistent language for seeded users with no saved preference; the locale
  // captures below override it with the locale cookie.
  test.use({ locale: "en-GB" });

  for (const [name, path, viewport] of views) {
    test(name, async ({ page }) => {
      await page.setViewportSize(viewport);
      const session = sessionFor(name);
      if (session) await login(page, session.email, session.host);
      await page.goto(`http://${session?.host ?? HOST}:3000${path}`);
      await settle(page);
      if (liveViews.has(name)) await waitForLive(page);
      if (
        ["portal", "portal-mobile", "workspace", "workspace-mobile"].includes(
          name,
        )
      ) {
        await expect(
          page.locator('.live-map-canvas[data-map-ready="true"]'),
        ).toBeVisible({ timeout: 60_000 });
      }
      if (name === "territorial") {
        await expect(page.locator('[data-map-ready="true"]')).toBeVisible({ timeout: 60_000 });
      }
      const dynamic: Locator[] = [page.locator("time"), page.locator(".dot")];
      if (name === "platform") {
        // Tenant created-at dates change on every fresh CI database.
        dynamic.push(page.locator(".resource-item .muted"));
      }
      await expect(page).toHaveScreenshot(`${name}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.01,
        animations: "disabled",
        mask: dynamic,
      });
    });
  }

  for (const locale of ["pt-PT", "de-DE", "ar-AE", "fa-IR", "he-IL"]) {
    test(`portal ${locale}`, async ({ page }) => {
      await page.setViewportSize(desktop);
      await page.context().addCookies([
        { name: "civitas_locale", value: locale, url: `http://${HOST}:3000` },
      ]);
      await page.goto(`http://${HOST}:3000/`);
      await settle(page);
      await expect(page.locator('[data-map-ready="true"]')).toBeVisible({
        timeout: 60_000,
      });
      await expect(page).toHaveScreenshot(`portal-${locale}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.01,
        animations: "disabled",
        // The edition date is today's date.
        mask: [page.locator("time")],
      });
    });
  }
});
