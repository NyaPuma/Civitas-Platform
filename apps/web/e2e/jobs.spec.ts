/**
 * The jobs journey: staff create a draft job posting, publish it, and it
 * appears on the public careers page at /careers.
 */
import { expect, test } from "@playwright/test";
import { login } from "./auth";

function localDateTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

test("job posting flows from draft to public careers", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const title = `Job opening ${Date.now()}`;
  const deadline = new Date(Date.now() + 30 * 86_400_000);

  // 1. Staff creates a draft at /jobs
  await page.goto("http://riverton.localhost:3000/jobs");
  await expect(
    page.getByRole("heading", { name: "Job postings" }),
  ).toBeVisible();

  await page.getByLabel(/title/i).fill(title);
  await page.getByLabel(/department/i).fill("Public Works");
  await page.getByLabel(/description/i).fill(
    "Support municipal infrastructure projects.",
  );
  await page.getByLabel(/requirements/i).fill(
    "Degree in civil engineering or equivalent experience.",
  );
  await page.getByLabel(/location/i).fill("Municipal headquarters");
  await page.getByLabel(/employment type/i).selectOption("full_time");
  await page
    .getByLabel(/application deadline/i)
    .fill(localDateTime(deadline));
  await page.getByRole("button", { name: /create draft/i }).click();

  const row = page.locator("li", { hasText: title });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/draft/i);

  // 2. Publish the job posting
  await row.getByRole("button", { name: /publish/i }).click();
  await expect(row).toContainText(/published/i);

  // 3. The published job appears on the public careers page
  await page.goto("http://riverton.localhost:3000/careers");
  await expect(
    page.getByRole("heading", { name: "Careers" }),
  ).toBeVisible();
  await expect(page.getByText(title)).toBeVisible();

  // 4. The public job detail page works
  await page.getByRole("link", { name: /view details/i }).first().click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(
    page.getByText("Support municipal infrastructure projects."),
  ).toBeVisible();
});

test("draft job postings are hidden from the public careers page", async ({
  page,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const title = `Draft job ${Date.now()}`;
  const deadline = new Date(Date.now() + 30 * 86_400_000);

  await page.goto("http://riverton.localhost:3000/jobs");
  await page.getByLabel(/title/i).fill(title);
  await page.getByLabel(/department/i).fill("Finance");
  await page.getByLabel(/description/i).fill("This draft should not be public.");
  await page
    .getByLabel(/application deadline/i)
    .fill(localDateTime(deadline));
  await page.getByRole("button", { name: /create draft/i }).click();

  // The draft exists on the staff board
  const row = page.locator("li", { hasText: title });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/draft/i);

  // But it is not on the public careers page
  await page.goto("http://riverton.localhost:3000/careers");
  await expect(page.getByText(title)).not.toBeVisible();
});
