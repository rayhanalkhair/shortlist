import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { RESUME_LINE, makePdf } from "../test/pdf/make-pdf";

/**
 * Resume import (S1) against the fake AI provider, which always answers with its fixture (Ana Putri,
 * one experience entry, two skills). Runs after profile.spec by file name, since applying adds
 * entries to the shared bank.
 */

async function expectNoAxeViolations(page: Page) {
  await expect(page).toHaveTitle(/.+/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
}

const pdf = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from(bytes),
});
const resumePdf = () => pdf("cv.pdf", makePdf([[RESUME_LINE, RESUME_LINE], [RESUME_LINE]]));
const alert = (page: Page, text: string | RegExp) =>
  page.getByRole("alert").filter({ hasText: text });

/** Start each test with no import waiting, whatever an earlier (failed) test left behind. */
test.beforeEach(async ({ page }) => {
  await page.goto("/profile/import");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  if ((await heading.textContent()) === "Review what we found.") {
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Discard import" }).click();
    await expect(page.getByText("Import discarded.")).toBeVisible();
  }
});

test("an empty form and bad files each get their own message", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Import your resume." })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Read resume" }).click();
  await expect(alert(page, "Choose a PDF or paste your resume text.")).toBeVisible();

  const input = page.locator('input[type="file"]');
  await input.setInputFiles(pdf("fake.pdf", new TextEncoder().encode("MZ not a pdf")));
  await page.getByRole("button", { name: "Read resume" }).click();
  await expect(alert(page, /not a PDF/)).toBeVisible();

  await input.setInputFiles(pdf("big.pdf", new Uint8Array(4 * 1024 * 1024 + 1)));
  await page.getByRole("button", { name: "Read resume" }).click();
  await expect(alert(page, /over 4 MB/)).toBeVisible();

  await input.setInputFiles(pdf("scan.pdf", makePdf([null, null])));
  await page.getByRole("button", { name: "Read resume" }).click();
  await expect(alert(page, /If it is a scan/)).toBeVisible();
  await expectNoAxeViolations(page);
});

test("short pasted text is refused and kept", async ({ page }) => {
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel("Resume text").fill("too short");
  await page.getByRole("button", { name: "Read resume" }).click();
  await expect(alert(page, /too short/)).toBeVisible();
  await expect(page.getByLabel("Resume text")).toHaveValue("too short");
});

test("review a pasted resume, then discard it after asking", async ({ page }) => {
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel("Resume text").fill(`${RESUME_LINE}\n`.repeat(4));
  await page.getByRole("button", { name: "Read resume" }).click();

  await expect(page.getByRole("heading", { name: "Review what we found." })).toBeVisible();
  await expect(page.getByText("Ana Putri")).toBeVisible();
  await expect(page.getByText("Built a design system in React and TypeScript.")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Discard", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Discard this import?")).toBeVisible();
  await expectNoAxeViolations(page);
  await dialog.getByRole("button", { name: "Keep reviewing" }).click();
  await expect(page.getByRole("heading", { name: "Review what we found." })).toBeVisible();

  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard import" }).click();
  await expect(page.getByText("Import discarded.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Import your resume." })).toBeVisible();
});

test("upload a PDF, review, apply, and find the entry on the profile", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "applying once is enough for the shared bank");
  await page.locator('input[type="file"]').setInputFiles(resumePdf());
  await page.getByRole("button", { name: "Read resume" }).click();

  await expect(page.getByRole("heading", { name: "Review what we found." })).toBeVisible();
  await page.getByRole("button", { name: "Apply import" }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole("heading", { name: "Frontend Engineer", level: 3 })).toBeVisible();
  await page.goto("/profile/import");
  await expect(page.getByRole("heading", { name: "Import your resume." })).toBeVisible();
});
