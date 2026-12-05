import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Profile bank (S2). Runs on both viewports against one shared database, so every test works on
 * entries with its own project-suffixed title and never assumes the bank is empty (except the
 * first test, which only runs on desktop, the first project to run).
 */

async function expectNoAxeViolations(page: Page) {
  // Next streams the title in; check the finished page, not a page mid-navigation.
  await expect(page).toHaveTitle(/.+/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
}

const card = (page: Page, title: string) => page.getByRole("article").filter({ hasText: title });

async function addExperience(page: Page, title: string, bullets: string[] = []) {
  await page.getByRole("button", { name: "Add experience" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  for (const [i, text] of bullets.entries()) {
    await page.getByRole("button", { name: "Add bullet" }).click();
    await page.getByLabel(`Bullet ${String(i + 1)}`, { exact: true }).fill(text);
  }
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(card(page, title)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/profile");
});

test("an empty bank shows one sentence and one action", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "needs the bank to be empty");
  await expect(
    page.getByText("Import your current resume, or add your first entry by hand."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Add an entry" })).toBeVisible();
  await expectNoAxeViolations(page);
});

test("add an entry with bullets, then it shows with its dates and bullets", async ({
  page,
}, info) => {
  const title = `Engineer ${info.project.name}`;
  await page.getByRole("button", { name: "Add experience" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Organisation").fill("Acme");
  await page.getByLabel("Start (YYYY-MM)").fill("2021-03");
  await page.getByLabel("I currently do this").check();
  await page.getByRole("button", { name: "Add bullet" }).click();
  await page.getByLabel("Bullet 1", { exact: true }).fill("Built a design system.");
  await page.getByRole("button", { name: "Save entry" }).click();

  const entry = card(page, title);
  await expect(entry).toContainText("Acme");
  await expect(entry).toContainText("2021-03 – Present");
  await expect(entry).toContainText("Built a design system.");
  await expectNoAxeViolations(page);
});

test("editing one bullet keeps the other and survives a reload", async ({ page }, info) => {
  const title = `Editor ${info.project.name}`;
  await addExperience(page, title, ["First bullet", "Second bullet"]);

  await page.getByRole("button", { name: `Edit ${title}`, exact: true }).click();
  await page.getByLabel("Bullet 1", { exact: true }).fill("First bullet edited");
  await page.getByRole("button", { name: "Save entry" }).click();

  await page.reload();
  const entry = card(page, title);
  await expect(entry).toContainText("First bullet edited");
  await expect(entry).toContainText("Second bullet");
  // Each list item starts with a decorative bullet mark, so match the end of its text.
  await expect(entry.locator("ul").first().getByRole("listitem")).toHaveText([
    /First bullet edited$/,
    /Second bullet$/,
  ]);
});

test("reorder entries with the keyboard buttons", async ({ page }, info) => {
  const a = `Alpha ${info.project.name}`;
  const b = `Beta ${info.project.name}`;
  await addExperience(page, a);
  await addExperience(page, b);

  const titles = () => page.locator("#section-experience article h3").allTextContents();
  const before = await titles();
  expect(before.indexOf(a)).toBeLessThan(before.indexOf(b));

  const moveUp = page.getByRole("button", { name: `Move ${b} up`, exact: true });
  await moveUp.focus();
  await page.keyboard.press("Enter");

  await expect
    .poll(async () => {
      const now = await titles();
      return now.indexOf(b) < now.indexOf(a);
    })
    .toBe(true);
  await expect(page.getByRole("status").filter({ hasText: `${b} moved to position` })).toHaveCount(
    1,
  );

  // The first entry cannot move up any further.
  const first = (await titles())[0] ?? "";
  await expect(page.getByRole("button", { name: `Move ${first} up`, exact: true })).toBeDisabled();
});

test("delete asks first and removes the entry", async ({ page }, info) => {
  const title = `Temporary ${info.project.name}`;
  await addExperience(page, title);
  await page.getByRole("button", { name: `Delete ${title}`, exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(`Delete ${title}?`)).toBeVisible();
  await expect(dialog.getByText("This cannot be undone.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(card(page, title)).toBeVisible();

  await page.getByRole("button", { name: `Delete ${title}`, exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete entry" }).click();
  await expect(card(page, title)).toHaveCount(0);
});

test("a form error names the problem next to the field and stays accessible", async ({ page }) => {
  await page.getByRole("button", { name: "Add experience" }).click();
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("Title is required.")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveAttribute("aria-invalid", "true");

  await page.getByLabel("Title", { exact: true }).fill("X");
  await page.getByLabel("Start (YYYY-MM)").fill("March 2021");
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("Use a date like 2021-03.")).toBeVisible();
  await expectNoAxeViolations(page);
});

test("skills merge case-insensitively", async ({ page }) => {
  // By role: while the page streams in, a hidden server copy of the field can still be in the DOM.
  const input = page.getByRole("textbox", { name: "Add skills (comma separated)" });
  await input.fill("TypeScript, React");
  await page.getByRole("button", { name: "Add skills" }).click();
  await expect(page.getByRole("button", { name: "Remove TypeScript" })).toBeVisible();

  await input.fill("typescript, REACT, Go");
  await page.getByRole("button", { name: "Add skills" }).click();
  await expect(page.getByRole("button", { name: "Remove Go" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove (TypeScript|typescript)$/ })).toHaveCount(
    1,
  );
  await expect(page.getByRole("button", { name: /^Remove (React|REACT)$/ })).toHaveCount(1);

  await page.getByRole("button", { name: "Remove Go" }).click();
  await expect(page.getByRole("button", { name: "Remove Go" })).toHaveCount(0);
});

test("details save and persist", async ({ page }, info) => {
  const name = `Ana ${info.project.name}`;
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Headline").fill("Frontend Engineer");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Details saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Edit details" }).click();
  await expect(page.getByLabel("Full name")).toHaveValue(name);
  await expectNoAxeViolations(page);
});

test("a bad link address is rejected next to its field", async ({ page }) => {
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByRole("button", { name: "Add link" }).click();
  await page.getByLabel("Link label 1").fill("Site");
  await page.getByLabel("Link address 1").fill("javascript:alert(1)");
  await page.getByLabel("Full name").fill("Ana");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Links must start with http:// or https://.")).toBeVisible();
});
