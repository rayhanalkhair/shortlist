import { expect, test } from "@playwright/test";
import { E2E } from "./env";
import { cleanIntake, expectNoAxeViolations, shot } from "./support";

/**
 * P3b: watchlist, "Run now" and saving a feed lead without pasting. The feeds are the app's
 * stand-ins (`FEEDS_PROVIDER=fake`), so nothing leaves the machine.
 */
test.beforeEach(cleanIntake);
test.afterAll(cleanIntake);

test("the watchlist takes a careers address, pauses and removes it", async ({ page }, info) => {
  await page.goto("/settings/watchlist");
  await expect(page.locator("#main").getByText("No company yet.")).toBeVisible();
  await expect(page.locator("#main").getByText("Nothing has been fetched yet.")).toBeVisible();
  await expectNoAxeViolations(page);

  const url = page.getByLabel("Careers page address");
  await url.fill("https://careers.example.test/acme");
  await page.getByRole("button", { name: "Add company" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "not a careers page" })).toBeVisible();
  await expectNoAxeViolations(page);

  await url.fill("https://jobs.lever.co/acme-labs");
  await url.press("Enter");
  await expect(page.getByText("Added Acme Labs.")).toBeVisible();
  await expect(page.getByText("Lever · acme-labs")).toBeVisible();
  await page.getByRole("button", { name: "Pause Acme Labs" }).click();
  await expect(page.getByText("Lever · acme-labs · paused")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "watchlist", info.project.name);
  await page.getByRole("button", { name: "Remove Acme Labs" }).click();
  await expect(page.locator("#main").getByText("No company yet.")).toBeVisible();
  await expect(url).toBeFocused();
});

test("Run now fills the inbox, and a feed lead is saved and parsed without pasting", async ({
  page,
}, info) => {
  await page.goto("/settings/watchlist");
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByText("Fetched. New leads: 1. Ranked: 1.")).toBeVisible();
  await expect(page.getByText(/Last fetch .* New leads: 1\./)).toBeVisible();
  await expectNoAxeViolations(page);

  await page.goto("/leads");
  await expect(page.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Remote OK", exact: true })).toHaveAttribute(
    "href",
    "https://remoteok.com",
  );
  await expectNoAxeViolations(page);
  await shot(page, "feed-leads", info.project.name);
  await page.getByRole("button", { name: "Save as job: Frontend Engineer" }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the cron route answers 401 without its secret and runs with it", async ({ request }) => {
  expect((await request.get("/api/cron/intake")).status()).toBe(401);
  const wrong = { authorization: "Bearer not-the-secret" };
  expect((await request.get("/api/cron/intake", { headers: wrong })).status()).toBe(401);
  const headers = { authorization: `Bearer ${E2E.env.CRON_SECRET}` };
  const response = await request.get("/api/cron/intake", { headers });
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "done", added: 1, failed: 0 });
});
