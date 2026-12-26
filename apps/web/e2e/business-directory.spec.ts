/**
 * The business directory journey: staff create a draft listing, publish it,
 * and it appears on the public suppliers page at /suppliers with search,
 * category and parish filters.
 */
import { expect, test } from "@playwright/test";
import { login } from "./auth";

test("business listing flows from draft to public suppliers directory", async ({
  page,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const name = `Padaria Teste ${Date.now()}`;

  // 1. Staff creates a draft at /directory
  await page.goto("http://riverton.localhost:3000/directory");
  await expect(
    page.getByRole("heading", { name: "Business directory" }),
  ).toBeVisible();

  await page.getByLabel(/^name/i).fill(name);
  await page.getByLabel(/category/i).selectOption("restaurant");
  await page.getByLabel(/description/i).fill("Fresh bread and pastries.");
  await page.getByLabel(/address/i).fill("Rua Principal 123");
  await page.getByLabel(/parish/i).fill("Sé");
  await page.getByLabel(/phone/i).fill("+351 210 123 456");
  await page.getByLabel(/email/i).fill("info@padaria.example.pt");
  await page.getByLabel(/longitude/i).fill("-8.61");
  await page.getByLabel(/latitude/i).fill("41.14");
  await page.getByRole("button", { name: /create draft/i }).click();

  const row = page.locator("li", { hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/draft/i);

  // 2. Publish the listing
  await row.getByRole("button", { name: /publish/i }).click();
  await expect(row).toContainText(/published/i);

  // 3. The published listing appears on the public suppliers page
  await page.goto("http://riverton.localhost:3000/suppliers");
  await expect(
    page.getByRole("heading", { name: "Local suppliers & services" }),
  ).toBeVisible();
  await expect(page.getByText(name)).toBeVisible();

  // 4. Search filter works
  await page.getByLabel(/search/i).fill("Padaria Teste");
  await page.getByRole("button", { name: /search/i }).click();
  await expect(page.getByText(name)).toBeVisible();

  // 5. Category filter works
  await page.getByLabel(/category/i).selectOption("restaurant");
  await expect(page.getByText(name)).toBeVisible();

  // 6. The public detail page works and shows contact info
  await page.getByRole("link", { name: /view details/i }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("+351 210 123 456")).toBeVisible();
  await expect(page.getByText("info@padaria.example.pt")).toBeVisible();
});

test("draft listings are hidden from the public suppliers page", async ({
  page,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const name = `Draft Business ${Date.now()}`;

  await page.goto("http://riverton.localhost:3000/directory");
  await page.getByLabel(/^name/i).fill(name);
  await page.getByLabel(/category/i).selectOption("retail");
  await page.getByLabel(/description/i).fill("This should not be public.");
  await page.getByLabel(/longitude/i).fill("-8.61");
  await page.getByLabel(/latitude/i).fill("41.14");
  await page.getByRole("button", { name: /create draft/i }).click();

  const row = page.locator("li", { hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/draft/i);

  // But it is not on the public suppliers page
  await page.goto("http://riverton.localhost:3000/suppliers");
  await expect(page.getByText(name)).not.toBeVisible();
});
