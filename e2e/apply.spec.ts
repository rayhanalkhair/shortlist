import { expect, test, type Page } from "@playwright/test";
import { RESUME_LINE } from "../test/pdf/make-pdf";
import { E2E } from "./env";
import { expectNoAxeViolations, shot, sql } from "./support";

/**
 * P4: tailor → freeze → letter → apply kit → applied, against the fake AI. Everything it makes is
 * removed, so the specs after it start empty.
 */
const POST = `Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React.
GraphQL is a plus. Build and maintain it with the team.`;

/** Frozen rows refuse deletion by design; only this throwaway database lifts the guard. */
const clean = () =>
  sql(
    "delete from application_answers",
    "delete from answer_bank",
    "delete from reviews",
    "alter table cover_letters disable trigger user",
    "delete from cover_letters",
    "alter table cover_letters enable trigger user",
    "alter table resume_versions disable trigger user",
    "delete from resume_versions",
    "alter table resume_versions enable trigger user",
    "delete from fit_assessments",
    "delete from jobs",
    "delete from resume_imports",
    "delete from profile_items",
    "delete from skills",
    "delete from profile",
    "delete from ai_calls",
  );

/** Fill today's token budget for the large model, which the drafting uses. */
const fillQuota = () =>
  sql(
    `insert into ai_calls
       (owner_id, feature, provider, model, prompt_version, est_tokens, total_tokens, status)
     select id, 'why_answers', 'fake', 'openai/gpt-oss-120b', 'e2e', 1, 190000, 'ok'
     from "user" where email = '${E2E.ownerEmail}'`,
  );
const emptyQuota = () => sql("delete from ai_calls where prompt_version = 'e2e'");

test.beforeEach(clean);
test.afterAll(clean);

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const main = (page: Page, text: string | RegExp) => page.locator("#main").getByText(text);
const press = async (page: Page, name: string) => {
  await button(page, name).focus();
  await page.keyboard.press("Enter");
};
const jobState = async () =>
  (
    await sql<{ status: string; updated: string }>(
      "select status, updated_at::text as updated from jobs",
    )
  )[0];

async function addJob(page: Page) {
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
  return page.url().split("?")[0] ?? "";
}

test("tailor, freeze, write a letter, use the apply kit and mark it submitted", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const jobUrl = await addJob(page);
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());

  // Nothing is ready yet, and opening the page changes nothing.
  const before = await jobState();
  await page.getByRole("link", { name: "Apply", exact: true }).click();
  await expect(main(page, "Not started.")).toBeVisible();
  await expect(main(page, /No frozen resume yet\./)).toBeVisible();
  await expect(main(page, "No frozen cover letter.")).toBeVisible();
  await expect(main(page, "No drafted answers yet.")).toBeVisible();
  await expect(main(page, "No saved answers yet.")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "apply-empty", info.project.name);
  expect(await jobState()).toEqual(before);

  await page.goto(`${jobUrl}/resumes`);
  await button(page, "Tailor a resume").click();
  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]{36}$/);
  await button(page, "Freeze this version").click();
  await expect(main(page, "Frozen, read only")).toBeVisible();
  await page.goto(`${jobUrl}/resumes`);
  await button(page, "Write a cover letter").click();
  await expect(page).toHaveURL(/\/cover-letters\/[0-9a-f-]{36}$/);
  await button(page, "Freeze this letter").click();
  await expect(main(page, "Frozen, read only")).toBeVisible();

  await page.goto("/settings/answers");
  await page.getByLabel("Kind").selectOption({ label: "Notice period" });
  await page.getByLabel("Answer", { exact: true }).fill("One month.");
  await button(page, "Add answer").click();
  await expect(page.locator("#main li h3")).toHaveText(["Notice period"]);

  await page.goto(`${jobUrl}/apply`);
  for (const [name, file] of [
    ["Download resume, version 1", "resume-ana-putri-v1.pdf"],
    ["Download cover letter 1", "cover-letter-ana-putri-v1.pdf"],
  ] as const) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(file);
  }

  // A saved answer is copied from the keyboard and the copy is announced.
  await press(page, "Copy Notice period");
  await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
  expect(await clipboard()).toBe("One month.");

  // Over the day's limit the reset time shows and nothing is drafted.
  await fillQuota();
  await press(page, "Draft the answers");
  await expect(page.getByRole("alert").filter({ hasText: /resets at 07:00 WIB/ })).toBeVisible();
  await expectNoAxeViolations(page);
  await emptyQuota();

  await press(page, "Draft the answers");
  await expect(button(page, "Copy Why this company")).toBeVisible();
  await expect(button(page, "Copy Why this role")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "apply-ready", info.project.name);
  await press(page, "Copy Why this role");
  await expect.poll(clipboard).toBe("I built a design system in React and TypeScript.");

  // An edit is checked like any other claim.
  await press(page, "Edit Why this role");
  const box = page.getByRole("textbox", { name: "Why this role" });
  await expect(box).toBeFocused();
  await box.fill("I have 12 years of React.");
  await press(page, "Save");
  await expect(
    page.getByRole("alert").filter({ hasText: "number your profile does not back" }),
  ).toBeVisible();
  await expectNoAxeViolations(page);
  await box.fill("I built the design system for Initech.");
  await press(page, "Save");
  await expect(main(page, /Not found in your profile or the post: "Initech"/)).toBeVisible();
  await expect(button(page, "Edit Why this role")).toBeFocused();
  await expectNoAxeViolations(page);

  // Drafting again over an edit asks first.
  await press(page, "Draft again");
  await expect(page.getByRole("alertdialog")).toContainText("Replace your edits?");
  await expectNoAxeViolations(page);
  await button(page, "Cancel").click();
  await expect(main(page, "I built the design system for Initech.")).toBeVisible();

  // Without a clipboard the text is selected instead.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("blocked"));
  });
  await press(page, "Copy Notice period");
  await expect(page.getByRole("status").filter({ hasText: "Copying did not work" })).toBeVisible();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("One month.");

  await press(page, "Start applying");
  await expect(main(page, "You are applying.")).toBeVisible();
  await expect(button(page, "Start applying")).toHaveCount(0);
  expect((await jobState())?.status).toBe("applying");
  await expectNoAxeViolations(page);

  await press(page, "I submitted it");
  await expect(main(page, /^Applied on /)).toBeVisible();
  await expect(button(page, "I submitted it")).toHaveCount(0);
  expect((await jobState())?.status).toBe("applied");
  await expectNoAxeViolations(page);

  await page.goto("/jobs?status=applied");
  await expect(page.getByRole("link", { name: /Frontend Engineer/ })).toBeVisible();
});
