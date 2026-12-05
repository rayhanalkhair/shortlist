import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E } from "./env";

/**
 * Jobs, tracker and fit (S3, S4, S5, S7) against the fake AI provider. The spec talks to the
 * throwaway E2E database to set up the bank, to fill the quota, and to clean up after itself, so
 * the specs around it see the state they expect.
 */
const POST = `Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React.
GraphQL is a plus. Apply by sending your CV on WhatsApp to the hiring team.`;
const ENTRY = "Tracker Test Engineer";

let db: Client;
let owner: string;

test.beforeAll(async () => {
  db = new Client({ connectionString: E2E.env.DATABASE_URL });
  await db.connect();
  const found = await db.query<{ id: string }>('select id from "user" where email = $1', [
    E2E.ownerEmail,
  ]);
  owner = found.rows[0]?.id ?? "";
});

/** Empty the AI log, which also empties the quota windows. */
async function clearCalls() {
  await db.query("update resume_imports set ai_call_id = null");
  await db.query("update fit_assessments set ai_call_id = null");
  await db.query("delete from ai_calls");
}

async function clean() {
  await db.query("delete from fit_assessments");
  await db.query("delete from jobs");
  await clearCalls();
  await db.query("delete from profile_items where title = $1", [ENTRY]);
  await db.query("delete from skills where name = 'Tracker Skill'");
}

test.beforeEach(async () => {
  await clean();
  // The newest entry, so the fake fit answer's "i1.b1" points at its bullet.
  await db.query(
    `insert into profile_items (owner_id, kind, title, org, start_date, is_current, bullets)
     values ($1, 'experience', $2, 'Acme', '2099-01-01', true, $3)`,
    [
      owner,
      ENTRY,
      JSON.stringify([{ id: "11111111-1111-4111-8111-111111111111", text: "Built it in React." }]),
    ],
  );
});

test.afterAll(async () => {
  await clean();
  await db.end();
});

async function expectNoAxeViolations(page: Page) {
  await expect(page).toHaveTitle(/.+/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
}

/** Fill today's token budget for the small model. */
const fillQuota = () =>
  db.query(
    `insert into ai_calls
       (owner_id, feature, provider, model, prompt_version, est_tokens, total_tokens, status)
     values ($1, 'parse_job', 'fake', 'openai/gpt-oss-20b', 'e2e', 1, 190000, 'ok')`,
    [owner],
  );

const alert = (page: Page, text: string | RegExp) =>
  page.getByRole("alert").filter({ hasText: text });
/** While a page streams, a hidden copy of its text can exist for a moment. */
const shown = (page: Page, text: string | RegExp, options?: { exact: boolean }) =>
  page.getByText(text, options).filter({ visible: true });
const textBox = (page: Page) => page.getByRole("textbox", { name: "Job post text" });

async function paste(page: Page, text = POST) {
  await page.goto("/jobs/new");
  await textBox(page).fill(text);
  await page.getByRole("button", { name: "Read job" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Frontend Engineer" })).toBeVisible();
}

test("the empty tracker and the empty form explain themselves", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByRole("heading", { name: "Start with a job post" })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("link", { name: "Paste a job" }).click();
  await expect(page.getByRole("heading", { name: "Paste a job." })).toBeVisible();
  await page.getByRole("button", { name: "Read job" }).click();
  await expect(alert(page, "Paste the post text or add a link.")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("textbox", { name: "Link (optional)" }).fill("https://127.0.0.1/job");
  await page.getByRole("button", { name: "Read job" }).click();
  await expect(alert(page, /private address/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Link (optional)" })).toHaveValue(
    "https://127.0.0.1/job",
  );
});

test("paste, read the flags, track the status, and find the same post again", async ({ page }) => {
  await paste(page);
  await expect(shown(page, "Contact moves to a chat app (medium)")).toBeVisible();
  await expect(shown(page, "Quality: caution")).toBeVisible();
  await expect(shown(page, "Not stated in the post.")).toBeVisible();
  await expectNoAxeViolations(page);
  const jobUrl = page.url();

  const applied = page.getByRole("button", { name: "Applied", exact: true });
  await applied.click();
  await expect(applied).toHaveAttribute("aria-pressed", "true");
  await expect(shown(page, /^Applied on /)).toBeVisible();
  await expect(applied).toBeFocused();

  await page.goto("/jobs");
  await expect(shown(page, "1 job tracked")).toBeVisible();
  await expect(page.getByRole("link", { name: /Frontend Engineer/ })).toBeVisible();
  await expectNoAxeViolations(page);
  const filters = page.getByRole("navigation", { name: "Filter by status" });
  await filters.getByRole("link", { name: /^Offer/ }).click();
  await expect(shown(page, "No jobs have this status.")).toBeVisible();
  await expectNoAxeViolations(page);
  await filters.getByRole("link", { name: /^Applied/ }).click();
  await expect(page.getByRole("link", { name: /Frontend Engineer/ })).toBeVisible();

  await paste(page);
  await expect(shown(page, "You already saved this post")).toBeVisible();
  expect(page.url()).toBe(`${jobUrl.split("?")[0] ?? ""}?existing=1`);
});

test("a failed read and a spent quota keep the text", async ({ page }) => {
  const failing = `${POST} [[fake:error]]`;
  await page.goto("/jobs/new");
  await textBox(page).fill(failing);
  await page.getByRole("button", { name: "Read job" }).click();
  await expect(alert(page, /unavailable/)).toBeVisible();
  await expect(textBox(page)).toHaveValue(failing);
  await expectNoAxeViolations(page);

  await fillQuota();
  await textBox(page).fill(POST);
  await page.getByRole("button", { name: "Read job" }).click();
  await expect(alert(page, /resets at 07:00 WIB/)).toBeVisible();
  await expect(textBox(page)).toHaveValue(POST);
  await expectNoAxeViolations(page);
});

test("check fit, follow the evidence, and see it go stale", async ({ page }) => {
  await paste(page);
  await page.getByRole("link", { name: "Fit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "How well do you fit?" })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Check fit" }).click();
  await expect(page.getByRole("heading", { name: "Requirements" })).toBeVisible();
  await expect(shown(page, "Missing", { exact: true })).toBeVisible();
  await expect(shown(page, "Not in the profile.")).toBeVisible();
  const evidence = page.getByRole("link", { name: `${ENTRY}, Acme, bullet 1` });
  await expect(evidence).toHaveAttribute("href", /\/profile#item-/);
  await expectNoAxeViolations(page);
  const fitUrl = page.url();

  await evidence.click();
  await expect(page.getByRole("heading", { name: ENTRY, level: 3 })).toBeVisible();
  await page.getByRole("textbox", { name: "Add skills (comma separated)" }).fill("Tracker Skill");
  await page.getByRole("button", { name: "Add skills" }).click();
  await expect(page.getByRole("button", { name: "Remove Tracker Skill" })).toBeVisible();

  await page.goto(fitUrl);
  await expect(shown(page, "Your profile changed since this check.")).toBeVisible();
  await expectNoAxeViolations(page);

  await fillQuota();
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(alert(page, /resets at 07:00 WIB/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Requirements" })).toBeVisible();
  await expectNoAxeViolations(page);

  await clearCalls();
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(shown(page, "Your profile changed since this check.")).toBeHidden();
});

test("a post too long to read whole says so", async ({ page }) => {
  await paste(page, `${POST} ${"We build web things. ".repeat(600)}`);
  await expect(shown(page, /Only the first 12,000 characters/)).toBeVisible();
  await expectNoAxeViolations(page);
});

test("an unknown job is not found", async ({ page }) => {
  for (const path of ["/jobs/nonsense", "/jobs/00000000-0000-4000-8000-000000000000/fit"]) {
    await page.goto(path);
    await expect(shown(page, "This page could not be found.")).toBeVisible();
  }
});
