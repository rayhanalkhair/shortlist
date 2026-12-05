import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E } from "./env";

/** STAR bank and likely questions (S11, S12), against the fake AI. */
const BULLET = "Built a design system in React and TypeScript.";

const POST = `Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React.
GraphQL is a plus. Build and maintain it with the team.`;

async function sql(...statements: string[]) {
  const db = new Client({ connectionString: E2E.env.DATABASE_URL });
  await db.connect();
  for (const statement of statements) await db.query(statement);
  await db.end();
}

const clean = () =>
  sql(
    ...[
      "mock_turns",
      "mock_sessions",
      "interview_question_sets",
      "star_stories",
      "application_answers",
      "fit_assessments",
      "jobs",
      "profile_items",
      "skills",
      "profile",
      "ai_calls",
    ].map((table) => `delete from ${table}`),
  );

/** A profile with one entry, put straight into the throwaway database. */
const seedProfile = () =>
  sql(
    `insert into profile (owner_id, full_name)
     select id, 'Ana Putri' from "user" where email = '${E2E.ownerEmail}'`,
    `insert into profile_items (owner_id, kind, title, org, is_current, bullets)
     select id, 'experience', 'Frontend Engineer', 'Acme', true,
       '[{"id":"00000000-0000-4000-8000-000000000001","text":"${BULLET}"}]'::jsonb
     from "user" where email = '${E2E.ownerEmail}'`,
  );

/** Fill today's token budget for the large model, which both prep features use. */
const fillQuota = () =>
  sql(
    `insert into ai_calls
       (owner_id, feature, provider, model, prompt_version, est_tokens, total_tokens, status)
     select id, 'tailor', 'fake', 'openai/gpt-oss-120b', 'e2e', 1, 190000, 'ok'
     from "user" where email = '${E2E.ownerEmail}'`,
  );
const emptyQuota = () => sql("delete from ai_calls where prompt_version = 'e2e'");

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

/** With SHOTS=1, keeps a picture of the screen for a human look. */
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  const path = `test-results/screens/${name}-${test.info().project.name}.png`;
  await page.screenshot({ path, fullPage: true });
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const alert = (page: Page, text: string | RegExp) =>
  page.getByRole("alert").filter({ hasText: text });

/** Move to a control and press a key on it, as a keyboard user would. */
async function press(page: Page, name: string, key = "Enter") {
  const target = button(page, name);
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}

test("draft a story, edit it and approve it from the keyboard", async ({ page }) => {
  await page.goto("/prep/stories");
  await expect(page.getByRole("heading", { level: 1, name: "STAR bank" })).toBeVisible();
  await expect(page.getByText("No stories yet.").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add entries to your profile" })).toBeVisible();
  await expectNoAxeViolations(page);

  await seedProfile();
  await page.reload();
  const entry = page.getByRole("checkbox", { name: "Frontend Engineer, Acme" });

  await press(page, "Draft with AI");
  await expect(alert(page, "Pick at least one entry.")).toBeVisible();
  await expectNoAxeViolations(page);

  await entry.focus();
  await page.keyboard.press("Space");
  await fillQuota();
  await press(page, "Draft with AI");
  await expect(alert(page, /limit/i)).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "stories-blocked");
  await emptyQuota();

  await press(page, "Draft with AI");
  const story = page.getByRole("article", { name: "Design system in React" });
  await expect(story).toBeVisible();
  await expect(story.getByText("Draft", { exact: true })).toBeVisible();
  await expect(story.getByText(BULLET)).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "stories-draft");

  await press(page, "Edit Design system in React");
  const result = page.getByRole("textbox", { name: "Result" });
  await expect(page.getByRole("textbox", { name: "Title" })).toBeFocused();
  await expectNoAxeViolations(page);
  await result.fill("Cut load time by 40%.");
  await press(page, "Save story");
  await expect(alert(page, /number your profile does not back: 40%/)).toBeVisible();
  await expectNoAxeViolations(page);
  await result.fill("Google adopted it.");
  await press(page, "Save story");

  await expect(button(page, "Edit Design system in React")).toBeFocused();
  const approve = button(page, "Approve Design system in React");
  await expect(approve).toHaveAttribute("aria-disabled", "true");
  await expectNoAxeViolations(page);
  const confirm = page.getByRole("checkbox", { name: 'I confirm "Google" is true' });
  await confirm.focus();
  await page.keyboard.press("Space");
  await press(page, "Approve Design system in React");
  await expect(story.getByText("Approved", { exact: true })).toBeVisible();
  await expect(button(page, "Edit Design system in React")).toBeFocused();
  await expect(story.getByRole("status")).toHaveText("Story approved.");
  await expectNoAxeViolations(page);
  await shot(page, "stories-approved");

  await press(page, "Delete Design system in React");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expectNoAxeViolations(page);
  await dialog.getByRole("button", { name: "Delete story" }).click();
  await expect(page.getByText("No stories yet.").filter({ visible: true })).toBeVisible();
});

test("an approved story asks for review when its entry is deleted", async ({ page }) => {
  await seedProfile();
  await seedStory();
  await page.goto("/prep/stories");
  const story = page.getByRole("article", { name: "Design system" });
  await expect(story.getByText("Approved", { exact: true })).toBeVisible();
  await sql("delete from profile_items");
  await page.reload();
  await expect(story.getByText("Needs review", { exact: true })).toBeVisible();
  await expect(button(page, "Approve Design system")).toBeVisible();
  await expectNoAxeViolations(page);
});

test("write a story by hand", async ({ page }) => {
  await seedProfile();
  await page.goto("/prep/stories");
  await press(page, "Write one yourself");
  await page.getByRole("textbox", { name: "Title" }).fill("A hard week");
  await page.getByRole("textbox", { name: "Action" }).fill("I paired with the team.");
  await press(page, "Save story");
  await expect(page.getByRole("article", { name: "A hard week" })).toBeVisible();
  await expect(button(page, "Write one yourself")).toBeVisible();
});

/** Save a job through the real screen and return its address. */
async function pasteJob(page: Page) {
  await page.goto("/jobs/new");
  await page.getByRole("textbox", { name: "Job post text" }).fill(POST);
  await button(page, "Read job").click();
  await expect(page.getByRole("heading", { level: 1, name: "Frontend Engineer" })).toBeVisible();
  return page.url().split("?")[0] ?? "";
}

test("the job tabs work from the keyboard and mark where you are", async ({ page }) => {
  const jobUrl = await pasteJob(page);
  const tabs = page.getByRole("navigation", { name: "Job sections" });
  const tab = (name: string) => tabs.getByRole("link", { name, exact: true });
  await expect(tab("Overview")).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Apply" })).toBeVisible();

  await tab("Overview").focus();
  await page.keyboard.press("Tab");
  await expect(tab("Fit")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${jobUrl}/fit`);
  await expect(tab("Fit")).toHaveAttribute("aria-current", "page");
  await expect(tab("Overview")).not.toHaveAttribute("aria-current", "page");
  // The header is shared, so it stays one header and focus stays on the tab.
  await expect(tab("Fit")).toBeFocused();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expectNoAxeViolations(page);

  // A fit check updates the score shown above the tabs.
  await seedProfile();
  await button(page, "Check fit").click();
  await expect(page.getByRole("heading", { name: "Requirements" })).toBeVisible();
  await expect(page.getByText("Fit score").first()).toBeAttached();
});

/** An approved story linked to the seeded entry. */
const seedStory = () =>
  sql(
    `insert into star_stories (id, owner_id, title, situation, task, action, result, status, approval)
     select '00000000-0000-4000-8000-000000000002', id, 'Design system', '', '',
       '${BULLET}', '', 'approved',
       '{"itemIds":[],"confirmed":[]}'::jsonb
     from "user" where email = '${E2E.ownerEmail}'`,
    `insert into star_story_items (story_id, item_id, owner_id)
     select '00000000-0000-4000-8000-000000000002', id, owner_id from profile_items`,
  );

test("likely questions: empty, blocked, grouped with stories, written again", async ({ page }) => {
  await seedProfile();
  await seedStory();
  const jobUrl = await pasteJob(page);
  await page.getByRole("link", { name: "Fit", exact: true }).click();
  await button(page, "Check fit").click();
  await expect(page.getByRole("heading", { name: "Requirements" })).toBeVisible();

  const tabs = page.getByRole("navigation", { name: "Job sections" });
  await tabs.getByRole("link", { name: "Prep", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${jobUrl}/prep`);
  await expect(page.getByRole("heading", { name: "No questions yet." })).toBeVisible();
  await expectNoAxeViolations(page);

  await fillQuota();
  await press(page, "Write likely questions");
  await expect(alert(page, /limit/i)).toBeVisible();
  await expectNoAxeViolations(page);
  await emptyQuota();

  await press(page, "Write likely questions");
  await expect(button(page, "Write them again")).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Questions written." })).toHaveCount(1);
  for (const name of ["Behavioral", "Technical", "Role", "Company"]) {
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  }
  const gap = page.getByRole("listitem").filter({ hasText: "get started with GraphQL" });
  await expect(gap.getByText("Gap: GraphQL")).toBeVisible();
  await expect(gap.getByText(/your fit check marked it missing/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Design system", exact: true })).toHaveAttribute(
    "href",
    "/prep/stories#story-00000000-0000-4000-8000-000000000002",
  );
  await expectNoAxeViolations(page);
  await shot(page, "prep-questions");

  // A failed run keeps the questions on screen.
  await fillQuota();
  await press(page, "Write them again");
  await expect(alert(page, /limit/i)).toBeVisible();
  await expect(gap).toBeVisible();
  await expectNoAxeViolations(page);
  await emptyQuota();
  await sql("update ai_calls set created_at = now() - interval '2 days'");
  await press(page, "Write them again");
  await expect(alert(page, /limit/i)).toHaveCount(0);
  await expect(gap).toHaveCount(1);
  await expect(button(page, "Write them again")).toHaveAttribute("aria-disabled", "false");

  await page.getByRole("link", { name: "Design system", exact: true }).click();
  await expect(page.getByRole("article", { name: "Design system" })).toBeVisible();
});
