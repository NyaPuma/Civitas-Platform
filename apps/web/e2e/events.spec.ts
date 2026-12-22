/**
 * The municipal events agenda: staff create and publish an event from
 * `/events`; it then appears in the public agenda and as a static
 * (non-pulsing) pin on the live map at `/`.
 */
import { expect, test } from "@playwright/test";
import { login } from "./auth";

function localDateTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

test("creating and publishing an event from /events shows it in the agenda and as a pin on /", async ({
  page,
}) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  const title = `Agenda check ${Date.now()}`;

  await page.goto("http://riverton.localhost:3000/events");
  await expect(
    page.getByRole("heading", { name: "Municipal events agenda" }),
  ).toBeVisible();

  const starts = new Date(Date.now() + 24 * 3_600_000);
  const ends = new Date(Date.now() + 30 * 3_600_000);
  await page.getByLabel(/title/i).fill(title);
  await page.getByLabel(/body/i).fill("Stalls and music in the square");
  await page.getByLabel(/starts at/i).fill(localDateTime(starts));
  await page.getByLabel(/ends at/i).fill(localDateTime(ends));
  await page.getByLabel(/place/i).fill("Market square");
  await page.getByLabel(/longitude/i).fill("-8.62");
  await page.getByLabel(/latitude/i).fill("41.16");
  await page.getByRole("button", { name: /create draft/i }).click();

  const row = page.locator("li", { hasText: title });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/draft/i);
  await row.getByRole("button", { name: /publish/i }).click();
  await expect(row).toContainText(/published/i);

  // The published event is part of the public agenda on the same page.
  await expect(
    page.getByRole("heading", { name: "Municipal events agenda" }),
  ).toBeVisible();
  await expect(page.locator("#events-agenda").getByText(title)).toBeVisible();

  // And it is a static pin on the live map (no pulse ring, no pulsing class).
  await page.goto("http://riverton.localhost:3000/");
  const pin = page.locator(".live-pin-event");
  await expect(pin.first()).toBeVisible();
  await expect(pin.first()).not.toHaveClass(/pulsing/);
  await expect(pin.first().locator(".live-pin-ring")).toHaveCount(0);
});
