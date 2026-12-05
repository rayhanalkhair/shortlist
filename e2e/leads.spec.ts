import { expect, test } from "@playwright/test";
import { cleanIntake, deliver, expectNoAxeViolations, shot, sql } from "./support";

/** The leads inbox (S16) in each of its states, against the fake AI provider. */
const alert = (id: string, subject: string, path: string, verified = true) => ({
  id,
  subject,
  verified,
  html: `<p><a href="https://jobs.example.test/${path}">Frontend Engineer</a> Acme</p>`,
});

test.beforeEach(cleanIntake);
test.afterAll(cleanIntake);

test("empty, then mail to lead, rank, dismiss, restore", async ({ page }, info) => {
  await page.goto("/leads");
  await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No leads yet" })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "leads-empty", info.project.name);

  await deliver(alert("m1", "New jobs for you", "1"), alert("m2", "Spoofed", "2", false));
  await page.reload();
  await expect(page.getByText("Not read yet.")).toBeVisible();
  await page.getByText("Set aside: 1").click();
  await expect(page.getByText("Spoofed")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Read now: New jobs for you" }).click();
  await expect(page.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible();
  const link = page.getByRole("link", { name: /Open on jobs\.example\.test/ });
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByText("Not ranked yet").last()).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "leads-unranked", info.project.name);

  await page.getByRole("button", { name: "Rank new leads (1)" }).click();
  await expect(page.getByText("The title matches what you are looking for.")).toBeVisible();
  await expect(page.getByText("Leads ranked: 1. Still waiting: 0.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(page.getByRole("button", { name: /Rank new leads/ })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await shot(page, "leads-ranked", info.project.name);

  await page.getByRole("button", { name: "Dismiss Frontend Engineer" }).click();
  await expect(page.getByText("No new leads.")).toBeVisible();
  await expect(page.getByText("Dismissed: Frontend Engineer")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expectNoAxeViolations(page);
  await page.getByRole("link", { name: /Dismissed/ }).click();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Restore Frontend Engineer" }).click();
  await expect(page.getByText("Nothing dismissed.")).toBeVisible();
});

test("a blocked ranking and a failed mail say so, and the mail can be retried", async ({
  page,
}) => {
  await deliver(alert("m3", "Stuck alert", "3"));
  await sql(
    "update inbound_emails set status = 'failed', attempts = 3",
    `insert into job_leads (owner_id, source, external_id, url, title, location)
       select id, 'email_linkedin', 'x1', 'https://jobs.example.test/x1', 'Data Engineer', 'Bandung'
       from "user"`,
    `insert into ai_calls
       (owner_id, feature, provider, model, prompt_version, est_tokens, total_tokens, status, created_at)
     select id, 'lead_extract', 'fake', 'openai/gpt-oss-20b', 'e2e', 1, 40000, 'ok',
       now() - interval '2 minutes' from "user"`,
  );
  await page.goto("/leads");
  await expect(page.locator("#main").getByText("Could not be read.")).toBeVisible();
  await page.getByRole("button", { name: "Rank new leads (1)" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "daily AI limit" })).toBeVisible();
  await expectNoAxeViolations(page);

  await sql("delete from ai_calls");
  await page.getByRole("button", { name: "Read now: Stuck alert" }).click();
  await expect(page.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Alert emails" })).toHaveCount(0);
});

test("a lead is saved as a job from pasted text, without opening its address", async ({ page }) => {
  await sql(
    `insert into job_leads (owner_id, source, external_id, url, title)
       select id, 'email_linkedin', 'x2', 'https://jobs.example.test/x2', 'Frontend Engineer'
       from "user"`,
  );
  await page.goto("/leads");
  await page.getByRole("link", { name: "Save as job: Frontend Engineer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Save a lead as a job" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: /link/i })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Paste|too short/ })).toBeVisible();
  await page
    .locator("textarea")
    .fill("Frontend Engineer at Acme, Jakarta. You will build the web app in React every day.");
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}/);
  await page.goto("/leads?status=promoted");
  await expect(page.getByRole("link", { name: "Open job" })).toBeVisible();
  await expectNoAxeViolations(page);
});
