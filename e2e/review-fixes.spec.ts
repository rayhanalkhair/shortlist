import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { RESUME_LINE } from "../test/pdf/make-pdf";
import { E2E } from "./env";

/** Behaviour found missing in the phase 2 review. */

async function openSidebarOnPhone(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole("button", { name: "Toggle Sidebar" }).click();
}

async function addExperience(page: Page, title: string) {
  await page.getByRole("button", { name: "Add experience" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByRole("heading", { name: title, level: 3 })).toBeVisible();
}

async function startReview(page: Page) {
  await page.goto("/profile/import");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel("Resume text").fill(`${RESUME_LINE}\n`.repeat(4));
  await page.getByRole("button", { name: "Read resume" }).click();
  await expect(page.getByRole("heading", { name: "Review what we found." })).toBeVisible();
}

test("keyboard focus stays with the entry through reorder, edit and delete", async ({
  page,
}, info) => {
  const names = ["One", "Two", "Three"].map((n) => `Focus ${n} ${info.project.name}`);
  const last = names[2] ?? "";
  await page.goto("/profile");
  for (const name of names) await addExperience(page, name);

  const up = page.getByRole("button", { name: `Move ${last} up`, exact: true });
  await up.focus();
  for (let press = 0; press < 2; press += 1) {
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("status").filter({ hasText: `${last} moved to position` }),
    ).toHaveCount(1);
    await expect(up).not.toHaveAttribute("aria-disabled", "true");
    await expect(up).toBeFocused();
  }

  const edit = page.getByRole("button", { name: `Edit ${last}`, exact: true });
  await edit.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Start (YYYY-MM)")).not.toHaveAttribute("inputmode", "numeric");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(edit).toBeFocused();

  for (const name of names) {
    await page.getByRole("button", { name: `Delete ${name}`, exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete entry" }).click();
    await expect(page.getByRole("heading", { name, level: 3 })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add experience" })).toBeFocused();
  }
});

test("a failed delete says so inside the dialog", async ({ page }, info) => {
  const title = `Stale ${info.project.name}`;
  await page.goto("/profile");
  await addExperience(page, title);
  const other = await page.context().newPage();
  await other.goto("/profile");

  await other.getByRole("button", { name: `Delete ${title}`, exact: true }).click();
  await other.getByRole("alertdialog").getByRole("button", { name: "Delete entry" }).click();
  await expect(other.getByRole("heading", { name: title, level: 3 })).toHaveCount(0);

  await page.getByRole("button", { name: `Delete ${title}`, exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Delete entry" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
});

test("a review that is gone elsewhere is replaced, with a message", async ({ page }) => {
  await startReview(page);
  const other = await page.context().newPage();
  await other.goto("/profile/import");
  await other.getByRole("button", { name: "Discard", exact: true }).click();
  await other.getByRole("alertdialog").getByRole("button", { name: "Discard import" }).click();
  await expect(other.getByText("Import discarded.")).toBeVisible();

  await page.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByText("That import is no longer waiting for review.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Import your resume." })).toBeVisible();
});

test("a blocked AI quota names the reset time once", async ({ page }) => {
  const db = new Client({ connectionString: E2E.env.DATABASE_URL });
  await db.connect();
  const added = await db.query<{ id: string }>(
    `insert into ai_calls (owner_id, feature, provider, model, prompt_version, est_tokens, total_tokens, status)
     select id, 'import', 'fake', 'openai/gpt-oss-120b', 'e2e', 1, 10000000, 'ok' from "user" limit 1
     returning id`,
  );
  try {
    await page.goto("/profile/import");
    await page.getByRole("button", { name: "Paste text" }).click();
    await page.getByLabel("Resume text").fill(`${RESUME_LINE}\n`.repeat(4));
    await page.getByRole("button", { name: "Read resume" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "daily AI limit" })).toHaveText(
      "The daily AI limit is reached. It resets at 07:00 WIB.",
    );
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
  } finally {
    await db.query("delete from ai_calls where id = $1", [added.rows[0]?.id]);
    await db.end();
  }
});

test("one main region and a named navigation", async ({ page, isMobile }) => {
  await page.goto("/profile");
  await expect(page.getByRole("main")).toHaveCount(1);
  await openSidebarOnPhone(page, isMobile);
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
});

test("a failed sign-out stays signed in and says so", async ({ page, isMobile }) => {
  await page.route("**/api/auth/sign-out", (route) => route.fulfill({ status: 500, body: "{}" }));
  await page.goto("/profile");
  await openSidebarOnPhone(page, isMobile);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Sign out did not work. You are still signed in.")).toBeVisible();
  await expect(page).toHaveURL(/\/profile$/);
});
