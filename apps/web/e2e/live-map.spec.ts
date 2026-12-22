/**
 * The pulsing live map on the public portal and in the staff workspace,
 * against the real local stack. Requires: infra up, migrations + seed
 * applied, `npm run dev` running.
 *
 * A staff-created located incident is created through the staff BFF (the
 * incident form has no point picker yet) and must appear on the anonymous
 * portal over the hint topic without a reload, then disappear on resolve.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { login } from "./auth";

const PORTAL = "http://riverton.localhost:3000";

interface CreatedIncident {
  id: string;
  version: number;
}

async function createLocatedIncident(page: Page): Promise<CreatedIncident> {
  const title = `Live map check ${Date.now()} ${Math.random().toString(36).slice(2, 8)}`;
  return page.evaluate(async (incidentTitle) => {
    const response = await fetch("/api/incidents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: incidentTitle,
        type: "fire",
        severity: "critical",
        geometry: { lon: -8.62, lat: 41.16 },
      }),
    });
    if (!response.ok) throw new Error(`create failed: ${response.status}`);
    const body = (await response.json()) as { id: string; version: number };
    return { id: body.id, version: body.version };
  }, title);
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

function marker(page: Page, reference: string) {
  return page.locator(`.live-pin[data-reference="${reference}"]`);
}

function registerRow(page: Page, reference: string) {
  return page.locator(`[data-pin-reference="${reference}"]`);
}

test("a staff-created pin pulses on the anonymous portal without reload and disappears on resolve", async ({
  page,
  browser,
}: {
  page: Page;
  browser: Browser;
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");

  const anonymous = await browser.newContext();
  const portal = await anonymous.newPage();
  try {
    await portal.goto(PORTAL);
    await expect(
      portal.getByRole("heading", { name: "Live map" }),
    ).toBeVisible();
    // The existing edition content stays below the map.
    await expect(
      portal.getByRole("heading", { name: "Public notices" }),
    ).toBeVisible();

    const incident = await createLocatedIncident(page);
    try {
      const pin = marker(portal, incident.id);
      await expect(pin).toBeVisible();
      await expect(pin).toHaveClass(/live-pin-pulsing/);
      const animationName = await pin
        .locator(".live-pin-ring")
        .evaluate((element) => getComputedStyle(element).animationName);
      expect(animationName).not.toBe("none");
      await expect(registerRow(portal, incident.id)).toBeVisible();
      await expect(registerRow(portal, incident.id)).toContainText(/critical/i);

      await resolveIncident(page, incident);
      await expect(pin).toHaveCount(0);
      await expect(registerRow(portal, incident.id)).toHaveCount(0);
    } finally {
      await resolveIncident(page, incident).catch(() => undefined);
    }
  } finally {
    await anonymous.close();
  }
});

test("the workspace shows the same live pins layer", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/workspace");
  await expect(
    page.getByRole("heading", { name: "Live map" }),
  ).toBeVisible();

  const incident = await createLocatedIncident(page);
  try {
    await expect(marker(page, incident.id)).toBeVisible();
    await expect(registerRow(page, incident.id)).toBeVisible();
  } finally {
    await resolveIncident(page, incident).catch(() => undefined);
  }
});

test("the portal has no horizontal overflow at 390 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PORTAL);
  await expect(
    page.getByRole("heading", { name: "Live map" }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("the services directory lists one page per secretariat", async ({
  page,
}) => {
  await page.goto("http://riverton.localhost:3000/services");
  await expect(page.getByRole("heading", { name: /services/i })).toBeVisible();
  await page.getByRole("link", { name: /civil protection/i }).click();
  await expect(page).toHaveURL(/\/alerts/);
});

test("reduced motion produces no animated markers", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(PORTAL);
  await expect(
    page.getByRole("heading", { name: "Live map" }),
  ).toBeVisible();

  const incident = await createLocatedIncident(page);
  try {
    const pin = marker(page, incident.id);
    await expect(pin).toBeVisible();
    const animationName = await pin
      .locator(".live-pin-ring")
      .evaluate((element) => getComputedStyle(element).animationName);
    expect(animationName).toBe("none");
  } finally {
    await resolveIncident(page, incident).catch(() => undefined);
  }
});
