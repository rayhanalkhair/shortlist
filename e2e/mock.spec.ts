import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E } from "./env";

/** The text mock interview (S13), against the fake AI, driven from the keyboard. */
const BULLET = "Built a design system in React and TypeScript.";

const POST = `Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React.
GraphQL is a plus. Practise the interview with care.`;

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

const seedProfile = () =>
  sql(
    `insert into profile (owner_id, full_name)
     select id, 'Ana Putri' from "user" where email = '${E2E.ownerEmail}'`,
    `insert into profile_items (owner_id, kind, title, org, is_current, bullets)
     select id, 'experience', 'Frontend Engineer', 'Acme', true,
       '[{"id":"00000000-0000-4000-8000-000000000001","text":"${BULLET}"}]'::jsonb
     from "user" where email = '${E2E.ownerEmail}'`,
  );

/** Fill today's token budget for the large model, which the interview uses. */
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
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { name });
const alert = (page: Page, text: string | RegExp) =>
  page.getByRole("alert").filter({ hasText: text });

async function press(page: Page, name: string, key = "Enter") {
  const target = button(page, name);
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}

async function pasteJob(page: Page) {
  await page.goto("/jobs/new");
  await page.getByRole("textbox", { name: "Job post text" }).fill(POST);
  await button(page, "Read job").click();
  await expect(page.getByRole("heading", { level: 1, name: "Frontend Engineer" })).toBeVisible();
  return page.url().split("?")[0] ?? "";
}

/** Type an answer into the focused field and send it with the keyboard shortcut. */
async function answer(page: Page, text: string) {
  const field = page.getByRole("textbox", { name: "Your answer" });
  await expect(field).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press("Control+Enter");
  await expect(heading(page, "Feedback")).toBeFocused();
}

test("mock interview: three turns and a summary from the keyboard", async ({ page }) => {
  await seedProfile();
  const jobUrl = await pasteJob(page);

  await page.goto(`${jobUrl}/mock`);
  await expect(heading(page, "No questions to practise yet.")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("link", { name: "Go to the questions" }).click();
  await button(page, "Write likely questions").click();
  await page.getByRole("link", { name: "Practise a mock interview" }).click();
  await expect(page).toHaveURL(`${jobUrl}/mock`);
  await expect(
    page.getByRole("navigation", { name: "Job sections" }).getByRole("link", { name: "Prep" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(heading(page, "Practise this interview.")).toBeVisible();
  await expectNoAxeViolations(page);

  await press(page, "Start interview");
  await expect(page.getByText("Question 1 of 10")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your answer" })).toBeFocused();
  await expectNoAxeViolations(page);
  await shot(page, "mock-question");

  await page.keyboard.press("Control+Enter");
  await expect(alert(page, "Write your answer first.")).toBeVisible();
  await expectNoAxeViolations(page);

  const first = "I built the design system with the team.";
  await page.keyboard.type(first);
  await fillQuota();
  await page.keyboard.press("Control+Enter");
  await expect(alert(page, /limit/i)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your answer" })).toHaveValue(first);
  await expectNoAxeViolations(page);
  await shot(page, "mock-blocked");
  await emptyQuota();

  await press(page, "Get feedback");
  await expect(heading(page, "Feedback")).toBeFocused();
  await expect(page.getByText("Say what happened as a result.")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "mock-feedback");

  await press(page, "Next question");
  await expect(page.getByText("Follow-up", { exact: true })).toBeVisible();
  await expect(page.getByText("What was your own part in that?")).toBeVisible();
  await expect(page.getByText("Question 1 of 10")).toBeVisible();
  await answer(page, "I wrote the components.");

  await press(page, "Next question");
  await expect(page.getByText("Question 2 of 10")).toBeVisible();
  await expect(page.getByText("Follow-up", { exact: true })).toHaveCount(0);
  await answer(page, "I asked the team early.");

  // A reload offers the session instead of dropping straight back into it.
  await page.reload();
  await expect(heading(page, "You have an interview in progress.")).toBeVisible();
  await expect(page.getByText("3 answers so far.").filter({ visible: true })).toBeVisible();
  await expectNoAxeViolations(page);
  // Resuming shows the last feedback again, in case it was never read.
  await press(page, "Resume");
  await expect(heading(page, "Feedback")).toBeFocused();
  await press(page, "Next question");
  const unsent = page.getByRole("textbox", { name: "Your answer" });
  await expect(unsent).toBeFocused();
  await page.keyboard.type("Half an answer.");
  await press(page, "Finish interview");
  await expect(alert(page, "Send or clear your answer before finishing.")).toBeVisible();
  await unsent.fill("");

  await fillQuota();
  await press(page, "Finish interview");
  await expect(alert(page, /limit/i)).toBeVisible();
  await expectNoAxeViolations(page);
  await emptyQuota();
  await press(page, "Finish interview");
  await expect(heading(page, "Readiness: Medium")).toBeFocused();
  await expect(page.getByText(first)).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "mock-summary");

  // Save an answer as a STAR draft: a number that is neither said nor in the profile is refused.
  const open = button(page, `Save as STAR draft: What was your own part in that?`);
  await open.focus();
  await page.keyboard.press("Enter");
  const title = page.getByRole("textbox", { name: "Title" });
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("What was your own part in that?");
  await expect(button(page, "Run another mock")).toHaveCount(0);
  const action = page.getByRole("textbox", { name: "Action" });
  await expect(action).toHaveValue("I wrote the components.");
  await action.fill("I wrote 40 components.");
  await title.fill("Writing the components");
  await press(page, "Save story");
  await expect(alert(page, /does not back: 40/)).toBeVisible();
  await expectNoAxeViolations(page);
  await action.fill("I wrote the components.");
  await page.getByRole("checkbox", { name: "Frontend Engineer, Acme" }).check();
  await press(page, "Save story");
  const saved = page.getByRole("status").filter({ hasText: "Saved as a draft." });
  await expect(saved).toBeFocused();
  await expectNoAxeViolations(page);
  await saved.getByRole("link", { name: "Open the STAR bank" }).click();
  const story = page.getByRole("article", { name: "Writing the components" });
  await expect(story.getByText("Draft", { exact: true })).toBeVisible();
  await expect(story.getByText("Also backed by your practice answer.")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.goto(`${jobUrl}/mock`);

  await press(page, "Run another mock");
  await expect(page.getByText("Question 1 of 10")).toBeVisible();
  await page.reload();
  await expect(heading(page, "You have an interview in progress.")).toBeVisible();
  await press(page, "Abandon");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Abandon interview" }).click();
  await expect(heading(page, "Interview abandoned.")).toBeFocused();
  await expectNoAxeViolations(page);
  await expect(button(page, "Start interview")).toBeVisible();
});

test("an answer overtaken by another tab is kept to copy", async ({ page, context }) => {
  await seedProfile();
  const jobUrl = await pasteJob(page);
  await page.goto(`${jobUrl}/prep`);
  await button(page, "Write likely questions").click();
  await page.getByRole("link", { name: "Practise a mock interview" }).click();
  await press(page, "Start interview");
  await expect(page.getByRole("textbox", { name: "Your answer" })).toBeFocused();

  const other = await context.newPage();
  await other.goto(`${jobUrl}/mock`);
  await press(other, "Resume");
  await other.getByRole("textbox", { name: "Your answer" }).fill("Sent from the other tab.");
  await press(other, "Get feedback");
  await expect(heading(other, "Feedback")).toBeVisible();
  await other.close();

  await page.getByRole("textbox", { name: "Your answer" }).fill("Typed in the first tab.");
  await press(page, "Get feedback");
  await expect(page.getByText("Your answer was not sent.")).toBeVisible();
  await expect(
    page.getByRole("paragraph").filter({ hasText: "Typed in the first tab." }),
  ).toBeVisible();
  await expect(heading(page, "Feedback")).toBeFocused();
  await expectNoAxeViolations(page);
});
