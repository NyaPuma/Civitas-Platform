/**
 * Automated accessibility scans (axe) and a keyboard walk against the real
 * local stack. axe only covers machine-checkable WCAG 2.x A/AA rules; focus
 * order, reduced motion and touch-target sizing still need human review.
 * Requires: infra up, migrations + seed applied, `npm run dev` running.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const HOST = "http://riverton.localhost:3000";
const ADMIN = "admin@riverton.test";
const PLATFORM_ADMIN = "platform@civitas.test";
const PASSWORD: string = process.env.SEED_ADMIN_PASSWORD ?? "";
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

async function login(page: Page, email: string) {
  await page.goto(`${HOST}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${HOST}/workspace`);
}

/** WCAG 2.x A/AA violations axe rates serious or critical, with targets. */
async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((violation) =>
      ["serious", "critical"].includes(violation.impact ?? ""),
    )
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }));
}

for (const path of ["/", "/login"]) {
  test(`no serious accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(`${HOST}${path}`);
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test.describe("right-to-left locale", () => {
  // The browser advertises Arabic, so the portal negotiates ar-AE without
  // touching the shared locale cookie.
  test.use({ locale: "ar-AE" });

  test("no serious accessibility violations on the portal in Arabic", async ({
    page,
  }) => {
    await page.goto(`${HOST}/`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    expect(await seriousViolations(page)).toEqual([]);
  });
});

const signedInPages = [
  { path: "/workspace", email: ADMIN },
  { path: "/settings", email: ADMIN },
  { path: "/territorial", email: ADMIN },
  // The platform board only renders for a platform administrator.
  { path: "/platform", email: PLATFORM_ADMIN },
];

for (const { path, email } of signedInPages) {
  test(`no serious accessibility violations on ${path}`, async ({ page }) => {
    await login(page, email);
    await page.goto(`${HOST}${path}`);
    expect(await seriousViolations(page)).toEqual([]);
  });
}

/** The focused element and the focus indicator the browser computes for it. */
async function focused(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    const style = element ? getComputedStyle(element) : null;
    return {
      tag: element?.tagName.toLowerCase() ?? "none",
      text: (element?.textContent ?? "").trim().slice(0, 48),
      href: element?.getAttribute("href") ?? null,
      inRail: Boolean(element?.closest(".civic-rail")),
      outlineStyle: style?.outlineStyle ?? "none",
      outlineWidth: style?.outlineWidth ?? "0px",
    };
  });
}

test("masthead keyboard order is reachable, visible and the rail does not trap focus", async ({
  page,
}) => {
  await login(page, ADMIN);
  await page.goto(`${HOST}/workspace`);

  // The first Tab stop is the skip link, the way in for keyboard users.
  await page.keyboard.press("Tab");
  const first = await focused(page);
  expect(first.text).toMatch(/skip/i);
  expect(first.href).toBe("#main-content");
  await expect(page.locator("#main-content")).toHaveCount(1);
  expect(first.outlineStyle).not.toBe("none");
  expect(first.outlineWidth).not.toBe("0px");

  const navLabels = (
    await page.locator(".civic-masthead-nav a").allTextContents()
  ).map((label) => label.trim());
  expect(navLabels.length).toBeGreaterThan(0);

  const walked: Awaited<ReturnType<typeof focused>>[] = [];
  let reachedRail = false;
  let leftRail = false;
  // Bounded walk: the page has far fewer stops than this; the cap only keeps
  // a focus trap from looping forever.
  for (let step = 0; step < 160; step += 1) {
    await page.keyboard.press("Tab");
    const current = await focused(page);
    if (current.tag === "body") {
      // Focus left the document (browser chrome).
      leftRail = reachedRail;
      break;
    }
    // The Next.js dev overlay is framework chrome, not application UI; it is
    // absent from a production build.
    if (current.tag === "nextjs-portal") continue;
    walked.push(current);
    if (current.inRail) {
      reachedRail = true;
    } else if (reachedRail) {
      leftRail = true;
      break;
    }
  }

  // Every masthead link is in the tab order.
  for (const label of navLabels) {
    expect(walked.some((stop) => stop.text === label)).toBe(true);
  }

  // Every stop draws a visible focus indicator.
  expect(
    walked.filter(
      (stop) => stop.outlineStyle === "none" || stop.outlineWidth === "0px",
    ),
  ).toEqual([]);

  // The rail takes focus and hands it on again: not a trap.
  expect(reachedRail).toBe(true);
  expect(leftRail).toBe(true);
});
