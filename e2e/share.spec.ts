import { expect, test, type Browser, type Page } from "@playwright/test";
import { RESUME_LINE } from "../test/pdf/make-pdf";
import { E2E } from "./env";
import { expectNoAxeViolations, shot, sql } from "./support";

/**
 * P5: the owner shares a frozen resume, a guest with no account reviews it, the review shows beside
 * the critic, and revoking the link closes it. Everything made here is removed afterwards.
 */
const POST = `Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React.
GraphQL is a plus. Build and maintain it with the team.`;
const EMAIL = "ana.private@example.test";
const PHONE = "+62 812 5550000";
const UNKNOWN = `/r/${"A".repeat(43)}`;

/** Frozen rows refuse deletion by design; only this throwaway database lifts the guard. */
const clean = () =>
  sql(
    "delete from reviews",
    "delete from share_links",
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

test.beforeEach(clean);
test.afterAll(clean);

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const press = async (page: Page, name: string) => {
  await button(page, name).focus();
  await page.keyboard.press("Enter");
};

async function frozenResume(page: Page): Promise<string> {
  await page.goto("/profile/import");
  await button(page, "Paste text").click();
  await page.getByLabel("Resume text").fill(`${RESUME_LINE}\n`.repeat(4));
  await button(page, "Read resume").click();
  await button(page, "Apply import").click();
  await expect(page).toHaveURL(/\/profile$/);
  await sql(`update profile set email = '${EMAIL}', phone = '${PHONE}'`);
  await page.goto("/jobs/new");
  await page.getByRole("textbox", { name: "Job post text" }).fill(POST);
  await button(page, "Read job").click();
  await expect(page.getByRole("heading", { level: 1, name: "Frontend Engineer" })).toBeVisible();
  await page.goto(`${page.url().split("?")[0] ?? ""}/resumes`);
  await button(page, "Tailor a resume").click();
  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]{36}$/);
  await button(page, "Freeze this version").click();
  await expect(page.locator("#main").getByText("Frozen, read only")).toBeVisible();
  return page.url();
}

/** A browser with no cookie at all: the reviewer. */
async function guestPage(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  return { context, page: await context.newPage() };
}

test("share a frozen resume, review it as a guest, then revoke the link", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150_000);
  const resumeUrl = await frozenResume(page);
  await expect(page.getByText("No review yet. Share a link to ask for one.")).toBeVisible();
  await page.getByLabel("Link label").fill("Review by Dewi");
  await press(page, "Create link");
  await expect(page.getByText("Link created. Copy it now: it is not shown again.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Link for Review by Dewi" })).toBeVisible();
  const address = (await page.getByText(/\/r\/[A-Za-z0-9_-]{43}$/).textContent()) ?? "";
  const path = new URL(address).pathname;
  await expectNoAxeViolations(page);
  await shot(page, "share-created", info.project.name);
  // Only the hash is kept, so the address is gone after a reload.
  await page.reload();
  await expect(page.getByText(/\/r\/[A-Za-z0-9_-]{43}/)).toHaveCount(0);
  await expect(page.getByText(/Reviews: 0, comments: 0/)).toBeVisible();

  const guest = await guestPage(browser);
  const errors: string[] = [];
  guest.page.on("console", (m) => (m.type() === "error" ? errors.push(m.text()) : undefined));
  const response = await guest.page.goto(path);
  expect(response?.status()).toBe(200);
  const headers = response?.headers() ?? {};
  expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["cache-control"]).toContain("no-store");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["set-cookie"]).toBeUndefined();
  await expect(guest.page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(guest.page.getByRole("heading", { level: 1, name: "Resume review" })).toBeVisible();
  await expect(guest.page.getByRole("heading", { level: 2, name: "Ana Putri" })).toBeVisible();
  // Nothing about the owner's contact, the job, the label or any row id is sent to this browser.
  const html = (await response?.text()) ?? "";
  for (const secret of [
    EMAIL,
    "812 5550000",
    "GraphQL is a plus",
    "Review by Dewi",
    "sourceItem",
  ]) {
    expect(html, secret).not.toContain(secret);
  }
  const ids = await sql<{ id: string }>(
    `select id::text from jobs union select id::text from resume_versions
     union select id::text from profile_items union select id::text from share_links
     union select id::text from "user"`,
  );
  for (const { id } of ids) expect(html).not.toContain(id);
  await expect(guest.page.getByRole("link")).toHaveCount(0);
  await expectNoAxeViolations(guest.page);
  await shot(guest.page, "review-open", info.project.name);

  await press(guest.page, "Send my review");
  await expect(guest.page.getByRole("alert").filter({ hasText: "Enter your name" })).toBeVisible();
  await expectNoAxeViolations(guest.page);
  await guest.page.getByLabel("Your name").fill("Dewi");
  await guest.page.getByRole("button", { name: "Summary", exact: true }).click();
  await guest.page
    .getByLabel("Comment", { exact: true })
    .fill("Lead with the result. <b>not bold</b>");
  await press(guest.page, "Add comment");
  await expect(guest.page.getByLabel("Comment", { exact: true })).toBeFocused();
  await expect(guest.page.getByRole("heading", { name: "Your comments (1 of 50)" })).toBeVisible();
  await expectNoAxeViolations(guest.page);
  await shot(guest.page, "review-added", info.project.name);
  await press(guest.page, "Send my review");
  await expect(guest.page.getByText("Thank you. Your review was sent.")).toBeFocused();
  await expectNoAxeViolations(guest.page);
  expect(errors).toEqual([]);
  expect(await guest.context.cookies()).toEqual([]);

  // The owner's pages stay closed to the guest.
  for (const closed of ["/resumes/x", "/settings/share", "/jobs"]) {
    await guest.page.goto(closed);
    await expect(guest.page).toHaveURL(/\/sign-in$/);
  }

  await page.goto(resumeUrl);
  const reviews = page.getByRole("region", { name: "Reviews from people" });
  await expect(reviews.getByRole("heading", { name: "Dewi" })).toBeVisible();
  await expect(reviews.getByText("Lead with the result. <b>not bold</b>")).toBeVisible();
  await expect(page.getByRole("region", { name: "AI critic" })).toBeVisible();
  await expect(page.getByText(/Reviews: 1, comments: 1/).filter({ visible: true })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "share-reviewed", info.project.name);

  await page.goto("/settings/share");
  await expect(page.getByRole("link", { name: "Share links" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoAxeViolations(page);
  await press(page, "Revoke the link Review by Dewi");
  await press(page, "Keep");
  await expect(button(page, "Revoke the link Review by Dewi")).toBeFocused();
  await press(page, "Revoke the link Review by Dewi");
  await expect(button(page, "Revoke link")).toBeFocused();
  await expectNoAxeViolations(page);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Link revoked.")).toBeFocused();
  await expect(page.locator("#main").getByText("Revoked", { exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "share-settings", info.project.name);

  // Revoked, expired and unknown links give one answer.
  const answer = async (url: string) => {
    const res = await guest.page.goto(url);
    await expect(
      guest.page.getByRole("heading", { name: "This page does not exist." }),
    ).toBeVisible();
    expect(res?.headers()["cache-control"]).toContain("no-store");
    expect(res?.headers()["referrer-policy"]).toBe("no-referrer");
    return { status: res?.status(), text: await guest.page.locator("body").innerText() };
  };
  const revoked = await answer(path);
  expect(revoked.status).toBe(404);
  await expectNoAxeViolations(guest.page);
  await shot(guest.page, "review-gone", info.project.name);
  expect(await answer(UNKNOWN)).toEqual(revoked);
  expect(await answer("/r/nonsense")).toEqual(revoked);
  await sql("update share_links set revoked_at = null, expires_at = now() - interval '1 minute'");
  expect(await answer(path)).toEqual(revoked);
  await guest.context.close();
});

test("a link that stops working while the page is open refuses the review", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await frozenResume(page);
  await page.getByLabel("Link label").fill("Mentor");
  await press(page, "Create link");
  const address = (await page.getByText(/\/r\/[A-Za-z0-9_-]{43}$/).textContent()) ?? "";
  const guest = await guestPage(browser);
  await guest.page.goto(new URL(address).pathname);
  await guest.page.getByLabel("Your name").fill("Dewi");
  await guest.page.getByLabel("Comment", { exact: true }).fill("Good.");
  await press(guest.page, "Add comment");
  await sql("update share_links set revoked_at = now()");
  await press(guest.page, "Send my review");
  await expect(
    guest.page.getByRole("heading", { name: "This page does not exist." }),
  ).toBeVisible();
  expect(await sql("select 1 from reviews")).toEqual([]);
  await guest.context.close();
});

test("a failure on the reviewer page says what to do and recovers", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await frozenResume(page);
  await page.getByLabel("Link label").fill("Mentor");
  await press(page, "Create link");
  const address = (await page.getByText(/\/r\/[A-Za-z0-9_-]{43}$/).textContent()) ?? "";
  const guest = await guestPage(browser);
  await sql("alter table share_links rename to share_links_away");
  try {
    await guest.page.goto(new URL(address).pathname);
    await expect(
      guest.page.getByRole("heading", { name: "The page could not be loaded." }),
    ).toBeVisible();
    await expectNoAxeViolations(guest.page);
  } finally {
    await sql("alter table share_links_away rename to share_links");
  }
  await press(guest.page, "Try again");
  await expect(guest.page.getByRole("heading", { level: 1, name: "Resume review" })).toBeVisible();
  await guest.context.close();
});

test("the sign-in cookie is not needed and the owner's address is never in the guest page", async ({
  browser,
}) => {
  const guest = await guestPage(browser);
  const res = await guest.page.goto(UNKNOWN);
  expect(res?.status()).toBe(404);
  expect(await res?.text()).not.toContain(E2E.ownerEmail);
  await guest.context.close();
});
