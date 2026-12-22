/**
 * The public Alerts and Roads service pages, against the real local stack.
 * Both pages consume only the sanitized public pin projection: a located
 * staff incident appears with its type label, severity stamp, reference and
 * updated time, but its title, description and location text never do, and
 * the roads page carries road closures only.
 */
import { expect, test, type Page } from "@playwright/test";
import { login } from "./auth";

const PORTAL = "http://riverton.localhost:3000";

interface CreatedIncident {
  id: string;
  version: number;
}

async function createLocatedIncident(
  page: Page,
  body: {
    title: string;
    description: string;
    location: string;
    type: string;
    severity: string;
    geometry: { lon: number; lat: number };
  },
): Promise<CreatedIncident> {
  return page.evaluate(async (payload) => {
    const response = await fetch("/api/incidents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`create failed: ${response.status}`);
    const created = (await response.json()) as {
      id: string;
      version: number;
    };
    return { id: created.id, version: created.version };
  }, body);
}

async function resolveIncident(
  page: Page,
  incident: CreatedIncident,
): Promise<void> {
  await page.evaluate(async ({ id, version }) => {
    const response = await fetch(`/api/incidents/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "resolved", expectedVersion: version }),
    });
    if (!response.ok) throw new Error(`resolve failed: ${response.status}`);
  }, incident);
}

/** The short public reference shown for an incident id (matches the detail page). */
function referenceOf(id: string): string {
  return `INC-${id.slice(0, 8).toUpperCase()}`;
}

test("alerts and roads pages show only public located records", async ({
  page,
}) => {
  await page.goto("http://riverton.localhost:3000/alerts");
  await expect(page.getByRole("heading", { name: /alerts/i })).toBeVisible();
  await expect(page.getByText(/out_of_service|road_accident/)).toHaveCount(0);
  await page.goto("http://riverton.localhost:3000/roads");
  await expect(page.getByRole("heading", { name: /road/i })).toBeVisible();
});

test("alerts lists every public pin sanitized and roads only closures", async ({
  page,
  browser,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const marker = `${Date.now()} ${Math.random().toString(36).slice(2, 8)}`;
  const fireSecret = `fire-description-${marker}`;
  const roadSecret = `closure-description-${marker}`;
  const fire = await createLocatedIncident(page, {
    title: `Services fire ${marker}`,
    description: fireSecret,
    location: `secret-fire-place-${marker}`,
    type: "fire",
    severity: "high",
    geometry: { lon: -8.621, lat: 41.161 },
  });
  const closure = await createLocatedIncident(page, {
    title: `Services closure ${marker}`,
    description: roadSecret,
    location: `secret-road-place-${marker}`,
    type: "road_closure",
    severity: "critical",
    geometry: { lon: -8.622, lat: 41.162 },
  });

  const anonymous = await browser.newContext();
  const visitor = await anonymous.newPage();
  try {
    await visitor.goto(`${PORTAL}/alerts`);
    await expect(
      visitor.getByRole("heading", { name: /alerts/i }),
    ).toBeVisible();
    await expect(visitor.getByText(referenceOf(fire.id))).toBeVisible();
    await expect(visitor.getByText(referenceOf(closure.id))).toBeVisible();
    await expect(visitor.getByText("Fire", { exact: true }).first()).toBeVisible();
    await expect(
      visitor.getByText("Road closure", { exact: true }).first(),
    ).toBeVisible();
    await expect(visitor.getByText(fireSecret)).toHaveCount(0);
    await expect(visitor.getByText(roadSecret)).toHaveCount(0);
    await expect(visitor.getByText(`secret-fire-place-${marker}`)).toHaveCount(0);
    await expect(visitor.getByText(`secret-road-place-${marker}`)).toHaveCount(0);
    // The map link is the way back to the live map register for a record.
    await expect(
      visitor.getByRole("link", { name: /view on map/i }).first(),
    ).toBeVisible();

    await visitor.goto(`${PORTAL}/roads`);
    await expect(
      visitor.getByRole("heading", { name: /road/i }),
    ).toBeVisible();
    await expect(visitor.getByText(referenceOf(closure.id))).toBeVisible();
    await expect(
      visitor.getByText("Road closure", { exact: true }).first(),
    ).toBeVisible();
    // The pin is the place: its coordinates are shown, nothing else.
    await expect(visitor.getByText(/41\.1620/)).toBeVisible();
    await expect(visitor.getByText(referenceOf(fire.id))).toHaveCount(0);
    await expect(visitor.getByText(roadSecret)).toHaveCount(0);

    await resolveIncident(page, closure);
    await visitor.goto(`${PORTAL}/roads`);
    await expect(visitor.getByText(referenceOf(closure.id))).toHaveCount(0);
  } finally {
    await resolveIncident(page, fire).catch(() => undefined);
    await resolveIncident(page, closure).catch(() => undefined);
    await anonymous.close();
  }
});
