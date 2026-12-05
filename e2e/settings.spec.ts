import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E } from "./env";

/** Settings (S14): search preferences and the quota tab with the background share. */
async function sql(...statements: string[]) {
  const db = new Client({ connectionString: E2E.env.DATABASE_URL });
  await db.connect();
  try {
    for (const statement of statements) await db.query(statement);
  } finally {
    // The throwaway database takes two connections; a leaked one fails every later query.
    await db.end();
  }
}

const clean = () =>
  sql(
    "delete from job_leads",
    "delete from inbound_emails",
    "delete from search_prefs",
    // Earlier specs leave an import that points at its AI call.
    "delete from resume_imports",
    "delete from ai_calls",
  );

test.beforeEach(clean);
test.afterAll(clean);

async function expectNoAxeViolations(page: Page) {
  await expect(page).toHaveTitle(/.+/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  const path = `test-results/screens/${name}-${test.info().project.name}.png`;
  await page.screenshot({ path, fullPage: true });
}

const form = (page: Page) => page.getByRole("form", { name: "Search preferences" });

test("preferences are saved, checked and kept after a reload", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expectNoAxeViolations(page);

  const title = page.getByRole("textbox", { name: "Add a target title" });
  await title.fill("Frontend Engineer");
  await title.press("Enter");
  await title.fill("Product Engineer");
  await form(page).getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Remove Product Engineer" }).click();
  // Typed but not added: saving keeps it.
  await title.fill("Web Engineer");
  await page.getByRole("textbox", { name: "Locations" }).fill("Jakarta, Singapore, jakarta");
  await page.getByRole("checkbox", { name: "Remote is fine" }).check();
  await page.getByRole("textbox", { name: "Minimum salary" }).fill("25000000");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Give both a salary and a currency" }),
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("textbox", { name: "Currency" }).fill("idr");
  await page.getByRole("textbox", { name: "Exclude keywords" }).fill("PHP, internship");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Currency" })).toHaveValue("IDR");
  await expectNoAxeViolations(page);
  await shot(page, "settings-prefs");

  await page.reload();
  const chips = page.getByRole("list", { name: "Target titles" }).getByRole("listitem");
  await expect(chips).toHaveText(["Frontend Engineer", "Web Engineer"]);
  await expect(page.getByRole("textbox", { name: "Locations" })).toHaveValue("jakarta, Singapore");
  await expect(page.getByRole("checkbox", { name: "Remote is fine" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Currency" })).toHaveValue("IDR");
});

test("the quota tab shows each model and the background share", async ({ page }) => {
  await sql(
    `insert into ai_calls
       (owner_id, feature, provider, model, prompt_version, est_tokens, total_tokens, status)
     select id, 'lead_extract', 'fake', 'openai/gpt-oss-20b', 'e2e', 1, 19000, 'ok'
     from "user" where email = '${E2E.ownerEmail}'`,
  );
  await page.goto("/settings");
  await page.getByRole("link", { name: "Quota" }).click();
  await expect(page).toHaveURL(/\/settings\/quota$/);
  await expect(page.getByRole("link", { name: "Quota" })).toHaveAttribute("aria-current", "page");
  const main = page.locator("#main");
  await expect(main.getByRole("meter", { name: "gpt-oss-20b" })).toHaveAttribute(
    "aria-valuenow",
    "10",
  );
  await expect(main.getByText("Background share: 10% (cap 21%).")).toBeVisible();
  await expect(main.getByRole("meter", { name: "gpt-oss-120b" })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "settings-quota");
});
