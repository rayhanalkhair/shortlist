import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { extractText, getDocumentProxy } from "unpdf";
import { RESUME_LINE } from "../test/pdf/make-pdf";
import { E2E } from "./env";

/**
 * The core loop: import → job → fit → tailor → freeze → PDF → critic → cover letter → PDF →
 * applied, against the fake AI.
 * It runs first by file name and removes everything it made, so the specs after it start empty.
 */
const POST = `Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React.
GraphQL is a plus. Apply by sending your CV on WhatsApp to the hiring team.`;
const BULLET = "Built a design system in React and TypeScript.";

async function clean() {
  const db = new Client({ connectionString: E2E.env.DATABASE_URL });
  await db.connect();
  // Frozen rows refuse deletion by design; only this throwaway database lifts the guard.
  await db.query("delete from reviews");
  await db.query("alter table cover_letters disable trigger user");
  await db.query("delete from cover_letters");
  await db.query("alter table cover_letters enable trigger user");
  await db.query("alter table resume_versions disable trigger user");
  await db.query("delete from resume_versions");
  await db.query("alter table resume_versions enable trigger user");
  for (const table of [
    "application_answers",
    "answer_bank",
    "mock_turns",
    "mock_sessions",
    "interview_question_sets",
    "star_stories",
    "fit_assessments",
    "jobs",
    "resume_imports",
    "profile_items",
    "skills",
    "profile",
    "ai_calls",
  ]) {
    await db.query(`delete from ${table}`);
  }
  await db.end();
}

/** Fill today's token budget for the large model, which tailoring uses. */
async function fillQuota() {
  const db = new Client({ connectionString: E2E.env.DATABASE_URL });
  await db.connect();
  await db.query(
    `insert into ai_calls
       (owner_id, feature, provider, model, prompt_version, est_tokens, total_tokens, status)
     select id, 'tailor', 'fake', 'openai/gpt-oss-120b', 'e2e', 1, 190000, 'ok'
     from "user" where email = $1`,
    [E2E.ownerEmail],
  );
  await db.end();
}

async function emptyQuota() {
  const db = new Client({ connectionString: E2E.env.DATABASE_URL });
  await db.connect();
  await db.query("delete from ai_calls where prompt_version = 'e2e'");
  await db.end();
}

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

const shown = (page: Page, text: string | RegExp, options?: { exact: boolean }) =>
  page.getByText(text, options).filter({ visible: true });
const alert = (page: Page, text: string | RegExp) =>
  page.getByRole("alert").filter({ hasText: text });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function downloadText(page: Page, link: string, file = "resume-ana-putri-v1.pdf") {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: link, exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(file);
  const bytes = new Uint8Array(readFileSync(await download.path()));
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
  return text;
}

test("import, tailor, freeze, critique, write a letter, download both and mark it applied", async ({
  page,
  playwright,
  baseURL,
}) => {
  test.setTimeout(120_000);

  await page.goto("/profile/import");
  await button(page, "Paste text").click();
  await page.getByLabel("Resume text").fill(`${RESUME_LINE}\n`.repeat(4));
  await button(page, "Read resume").click();
  await button(page, "Apply import").click();
  await expect(page).toHaveURL(/\/profile$/);

  await page.goto("/jobs/new");
  await page.getByRole("textbox", { name: "Job post text" }).fill(POST);
  await button(page, "Read job").click();
  await expect(page.getByRole("heading", { level: 1, name: "Frontend Engineer" })).toBeVisible();
  const jobUrl = page.url().split("?")[0] ?? "";

  await page.getByRole("link", { name: "Fit", exact: true }).click();
  await button(page, "Check fit").click();
  await expect(page.getByRole("heading", { name: "Requirements" })).toBeVisible();

  await page.getByRole("link", { name: "Resumes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No resume yet." })).toBeVisible();
  await expectNoAxeViolations(page);
  await button(page, "Tailor a resume").click();

  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Ana Putri" })).toBeVisible();
  await expect(shown(page, BULLET)).toBeVisible();
  await expect(shown(page, "Numbers, skills and sources match your profile.")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "resume-draft");
  const draftUrl = page.url();
  const pdfPath = `/api/resume-versions/${draftUrl.split("/").pop() ?? ""}/pdf`;

  // The source of a bullet opens and closes from the keyboard.
  const trace = button(page, "Show the source of bullet 1 of Frontend Engineer");
  await trace.focus();
  await page.keyboard.press("Enter");
  const source = page.getByRole("dialog", { name: "Source in your profile" });
  await expect(source).toContainText(BULLET);
  await expectNoAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(source).toBeHidden();
  await expect(trace).toBeFocused();

  await button(page, "Edit text").click();
  const bullet = page.getByRole("textbox", { name: "Bullet 1 of Frontend Engineer" });
  await expect(page.getByRole("textbox", { name: "Summary" })).toBeFocused();
  await expectNoAxeViolations(page);
  await shot(page, "resume-edit");
  await bullet.fill("Cut load time by 40% for Google.");
  await button(page, "Save draft").click();
  await expect(alert(page, /number your profile does not back: 40%/)).toBeVisible();
  await expect(bullet).toHaveValue("Cut load time by 40% for Google.");
  await expectNoAxeViolations(page);
  await bullet.fill("Built a design system for Google.");
  await button(page, "Save draft").click();

  await expect(shown(page, '"Google" is not in your profile text.')).toBeVisible();
  const freeze = button(page, "Freeze this version");
  await expect(freeze).toHaveAttribute("aria-disabled", "true");
  await expectNoAxeViolations(page);

  await shot(page, "resume-warning");

  expect(await downloadText(page, "Download draft PDF")).toContain("DRAFT");

  await page.getByRole("checkbox", { name: 'I confirm "Google" is true' }).check();
  await freeze.click();
  await expect(shown(page, "Frozen, read only")).toBeVisible();
  // Nothing of the resume can be edited; the only fields left are the share form's.
  await expect(page.getByRole("textbox")).toHaveAccessibleName("Link label");
  await expect(page.getByRole("checkbox")).toHaveAccessibleName("Show my contact details");
  await expect(button(page, "Edit text")).toHaveCount(0);
  await expectNoAxeViolations(page);

  await shot(page, "resume-frozen");

  const text = await downloadText(page, "Download PDF");
  for (const part of ["Ana Putri", "Built a design system for Google.", "TypeScript, React"]) {
    expect(text).toContain(part);
  }
  expect(text).not.toContain("DRAFT");

  const anonymous = await playwright.request.newContext({
    baseURL: baseURL ?? "",
    storageState: { cookies: [], origins: [] },
  });
  expect((await anonymous.get(pdfPath)).status()).toBe(401);
  await anonymous.dispose();

  // The critic reads the frozen version.
  await button(page, "Run the critic").click();
  const critic = page.getByRole("region", { name: "AI critic" });
  await expect(critic.getByText("This bullet gives no result.")).toBeVisible();
  await expect(critic.getByText("Frontend Engineer, bullet 1")).toBeVisible();
  await expect(critic.getByRole("listitem")).toHaveCount(2);
  await expectNoAxeViolations(page);
  await shot(page, "resume-critic");

  // Over the day's limit: the reset time shows, and the last review stays.
  await fillQuota();
  await button(page, "Run again").click();
  await expect(alert(page, /resets at 07:00 WIB/)).toBeVisible();
  await expect(critic.getByRole("listitem")).toHaveCount(2);
  await expectNoAxeViolations(page);
  await emptyQuota();

  await button(page, "Edit as new version").click();
  await expect(page).not.toHaveURL(draftUrl);
  await expect(button(page, "Freeze this version")).toBeVisible();

  await page.goto(`${jobUrl}/resumes`);
  await expect(page.getByRole("link", { name: "Version 2" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Version 1" })).toBeVisible();
  await expectNoAxeViolations(page);

  await shot(page, "resume-versions");

  await fillQuota();
  await button(page, "Tailor another").click();
  await expect(alert(page, /resets at 07:00 WIB/)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.reload();
  await expect(page.getByRole("link", { name: /^Version / })).toHaveCount(2);

  // The cover letter: write, edit, confirm the warning and freeze, by keyboard.
  await emptyQuota();
  await page.goto(`${jobUrl}/resumes`);
  const press = async (name: string) => {
    await button(page, name).focus();
    await page.keyboard.press("Enter");
  };
  await expectNoAxeViolations(page);
  await press("Write a cover letter");
  await expect(page).toHaveURL(/\/cover-letters\/[0-9a-f-]{36}$/);
  const letterUrl = page.url();
  await expect(shown(page, "Dear Hiring Team,")).toBeVisible();
  await expect(shown(page, "Numbers and sources match your profile.")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "letter-draft");
  const letterFile = "cover-letter-ana-putri-v1.pdf";
  expect(await downloadText(page, "Download draft PDF", letterFile)).toContain("DRAFT");

  await press("Edit text");
  await expect(page.getByRole("textbox", { name: "Greeting" })).toBeFocused();
  const second = page.getByRole("textbox", { name: "Paragraph 2" });
  await second.fill("I have 12 years of React.");
  await press("Save draft");
  await expect(alert(page, /number your profile does not back/)).toBeVisible();
  await expectNoAxeViolations(page);
  await second.fill("I built a design system with Initech.");
  await press("Save draft");
  await expect(shown(page, '"Initech" is not in your profile text.')).toBeVisible();
  await expect(button(page, "Freeze this letter")).toHaveAttribute("aria-disabled", "true");
  await expectNoAxeViolations(page);
  await page.getByRole("checkbox", { name: 'I confirm "Initech" is true' }).focus();
  await page.keyboard.press("Space");
  await press("Freeze this letter");
  await expect(shown(page, "Frozen, read only")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(button(page, "Edit text")).toHaveCount(0);
  await expectNoAxeViolations(page);
  await shot(page, "letter-frozen");
  const letterText = await downloadText(page, "Download PDF", letterFile);
  for (const part of ["Dear Hiring Team,", "I built a design system with Initech.", "Ana Putri"]) {
    expect(letterText).toContain(part);
  }
  expect(letterText).not.toContain("DRAFT");
  const signedOut = await playwright.request.newContext({
    baseURL: baseURL ?? "",
    storageState: { cookies: [], origins: [] },
  });
  const letterPdf = `/api/cover-letters/${letterUrl.split("/").pop() ?? ""}/pdf`;
  expect((await signedOut.get(letterPdf)).status()).toBe(401);
  await signedOut.dispose();

  await page.goto(`${jobUrl}/resumes`);
  await expect(page.getByRole("link", { name: "Cover letter 1" })).toHaveAttribute(
    "href",
    new URL(letterUrl).pathname,
  );
  await expectNoAxeViolations(page);
  await fillQuota();
  await press("Write another");
  await expect(alert(page, /resets at 07:00 WIB/)).toBeVisible();
  await expectNoAxeViolations(page);

  await page.goto(jobUrl);
  await button(page, "Applied").click();
  await expect(shown(page, /^Applied on /)).toBeVisible();
});
