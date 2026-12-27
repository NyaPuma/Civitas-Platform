/**
 * The editorial journey: staff create a draft article, submit it for review,
 * approve it with a publish date in the past, and it appears on the public
 * news page at /news.
 */
import { expect, test } from "@playwright/test";
import { login } from "./auth";

test("editorial article flows from draft to public news", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const title = `Editorial check ${Date.now()}`;
  const body = "Latest news from the municipality council.";

  // 1. Staff creates a draft at /editorial
  await page.goto("http://riverton.localhost:3000/editorial");
  await expect(
    page.getByRole("heading", { name: "Editorial articles" }),
  ).toBeVisible();

  await page.getByLabel(/title/i).fill(title);
  await page.getByLabel(/body/i).fill(body);
  await page.getByRole("button", { name: /create draft/i }).click();

  const row = page.locator("li", { hasText: title });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/draft/i);

  // 2. Submit for review
  await row.getByRole("button", { name: /submit for review/i }).click();
  await expect(row).toContainText(/in review/i);

  // 3. Approve (admin has content:review)
  await row.getByRole("button", { name: /^approve$/i }).click();
  await expect(row).toContainText(/approved/i);

  // 4. The approved article appears on the public news page
  await page.goto("http://riverton.localhost:3000/news");
  await expect(
    page.getByRole("heading", { name: "Municipal news" }),
  ).toBeVisible();
  await expect(page.getByText(title)).toBeVisible();

  // 5. The public article detail page works
  await page.getByRole("link", { name: /read more/i }).first().click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText(body)).toBeVisible();
});

test("draft articles are hidden from the public news page", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const title = `Draft hidden ${Date.now()}`;

  await page.goto("http://riverton.localhost:3000/editorial");
  await page.getByLabel(/title/i).fill(title);
  await page.getByLabel(/body/i).fill("This draft should not be public.");
  await page.getByRole("button", { name: /create draft/i }).click();

  // The draft exists on the staff board
  const row = page.locator("li", { hasText: title });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/draft/i);

  // But it is not on the public news page
  await page.goto("http://riverton.localhost:3000/news");
  await expect(page.getByText(title)).not.toBeVisible();
});

test("editorial board loads with pagination controls", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");

  await page.goto("http://riverton.localhost:3000/editorial");
  await expect(
    page.getByRole("heading", { name: "Editorial articles" }),
  ).toBeVisible();

  // Create a few articles to ensure the board renders
  const timestamp = Date.now();
  for (let i = 0; i < 3; i++) {
    await page.getByLabel(/title/i).fill(`Pagination test ${timestamp}-${i}`);
    await page.getByLabel(/body/i).fill(`Body ${i}`);
    await page.getByRole("button", { name: /create draft/i }).click();
  }

  // The articles should be visible
  await expect(
    page.getByText(`Pagination test ${timestamp}-0`),
  ).toBeVisible();

  // The load more button should not be visible (not enough items for pagination)
  await expect(
    page.getByRole("button", { name: /load more/i }),
  ).not.toBeVisible();
});
