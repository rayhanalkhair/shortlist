import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, shot, sql } from "./support";

/** The reusable answers (S19): add, edit, reorder by keyboard, delete. */
const clean = () => sql("delete from answer_bank");
test.beforeEach(clean);
test.afterAll(clean);

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const names = (page: Page) => page.locator("#main li h3");

test("add, edit, reorder by keyboard and delete answers", async ({ page }, info) => {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Answers", exact: true }).click();
  await expect(page.locator("#main").getByText("No saved answers yet.")).toBeVisible();
  await expectNoAxeViolations(page);

  // An empty answer says what is missing.
  await button(page, "Add answer").click();
  await expect(page.getByRole("alert").filter({ hasText: "Write the answer." })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByLabel("Kind").selectOption({ label: "Notice period" });
  await expect(page.getByLabel("Name")).toHaveValue("Notice period");
  await page.getByLabel("Answer", { exact: true }).fill("One month.");
  await button(page, "Add answer").click();
  await expect(names(page)).toHaveText(["Notice period"]);
  // A fixed kind is offered once.
  await expect(page.getByLabel("Kind").getByRole("option", { name: "Notice period" })).toHaveCount(
    0,
  );

  await page.getByLabel("Kind").selectOption({ label: "Custom" });
  await page.getByLabel("Name").fill("Portfolio");
  await page.getByLabel("Answer", { exact: true }).fill("https://example.test/work");
  await button(page, "Add answer").click();
  await expect(names(page)).toHaveText(["Notice period", "Portfolio"]);

  const up = button(page, "Move Portfolio up");
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(names(page)).toHaveText(["Portfolio", "Notice period"]);
  await expect(page.getByRole("status").filter({ hasText: "now 1 of 2" })).toBeVisible();
  await expect(up).toBeFocused();

  await button(page, "Edit Notice period").click();
  const row = page.locator("#main li").filter({ has: page.getByRole("button", { name: "Save" }) });
  await row.getByLabel("Answer", { exact: true }).fill("Two weeks.");
  await expectNoAxeViolations(page);
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#main").getByText("Two weeks.")).toBeVisible();
  await expect(button(page, "Edit Notice period")).toBeFocused();
  await expectNoAxeViolations(page);
  await shot(page, "settings-answers", info.project.name);

  await page.reload();
  await expect(names(page)).toHaveText(["Portfolio", "Notice period"]);

  await button(page, "Delete Portfolio").click();
  await expectNoAxeViolations(page);
  await button(page, "Delete answer").click();
  await expect(names(page)).toHaveText(["Notice period"]);
});
