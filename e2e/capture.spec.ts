import { expect, test, type Page } from "@playwright/test";
import { E2E } from "./env";
import { cleanIntake, expectNoAxeViolations, shot, sql } from "./support";

/**
 * Capture (S17). The "job site" is a page served by the test itself on another origin; no real
 * site is visited.
 */
const APP = `http://localhost:${String(E2E.appPort)}`;
const SITE = "https://jobs.example.test";
const TEXT =
  "Frontend Engineer at Acme, Jakarta. You will build the web app in React and keep it fast.";

const payload = (over: Record<string, unknown> = {}) => ({
  url: `${SITE}/post/1`,
  title: "Frontend Engineer",
  text: TEXT,
  ...over,
});
const fragment = (value: unknown) => `/capture#c=${encodeURIComponent(JSON.stringify(value))}`;
const jobCount = async () =>
  (await sql<{ n: number }>("select count(*)::int as n from jobs"))[0]?.n;

test.beforeEach(cleanIntake);
test.afterAll(cleanIntake);

/** A page on the job site that opens capture and answers its `ready` with `message`. */
async function openFromSite(page: Page, message: unknown): Promise<Page> {
  await page
    .context()
    .route(`${SITE}/**`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Post</title><p>A job</p>" }),
    );
  await page.goto(`${SITE}/post/1`);
  const popup = page.waitForEvent("popup");
  await page.evaluate(
    ({ app, message }) => {
      const win = window.open(`${app}/capture`, "_blank");
      window.addEventListener("message", (event) => {
        if (event.source === win && event.origin === app) win?.postMessage(message, app);
      });
    },
    { app: APP, message },
  );
  return popup;
}

test("the handshake shows the page, and nothing is saved until Save", async ({ page }, info) => {
  const popup = await openFromSite(page, { type: "capture:page", payload: payload() });
  await expect(popup.getByRole("heading", { level: 1, name: "Capture a page" })).toBeVisible();
  await expect(popup.getByText(`${SITE}/post/1`)).toBeVisible();
  await expect(popup.getByText("Sent by a page on this site.")).toBeVisible();
  await expect(popup.getByText(`${String(TEXT.length)} characters`)).toBeVisible();
  await expectNoAxeViolations(popup);
  await shot(popup, "capture-ready", info.project.name);
  expect(await jobCount()).toBe(0);

  // By keyboard.
  await popup.getByRole("button", { name: "Save job" }).press("Enter");
  await expect(popup).toHaveURL(/\/jobs\/[0-9a-f-]{36}/);
  expect(await jobCount()).toBe(1);
});

test("a payload claiming another site's address is refused", async ({ page }) => {
  const popup = await openFromSite(page, {
    type: "capture:page",
    payload: payload({ url: "https://bank.example.test/" }),
  });
  await expect(popup.getByRole("alert").filter({ hasText: "could not be read" })).toBeVisible();
  await expect(popup.getByRole("button", { name: "Save job" })).toHaveCount(0);
  await expectNoAxeViolations(popup);
});

test("the fragment path works, leaves the address bar and says it is unchecked", async ({
  page,
}) => {
  await page.goto(fragment(payload()));
  await expect(page.getByText(/came in the link and was not checked/)).toBeVisible();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expectNoAxeViolations(page);
  await expect(page).toHaveURL(/\/capture$/);
  expect(await jobCount()).toBe(0);
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByText(/Nothing arrived/)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.reload();
  await expect(page.getByText(/Nothing arrived/)).toBeVisible();
});

test("a malformed fragment is refused", async ({ page }) => {
  await page.goto(fragment({ url: "javascript:alert(1)", title: "x", text: "y" }));
  await expect(page.getByRole("alert").filter({ hasText: "could not be read" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save job" })).toHaveCount(0);
  expect(await jobCount()).toBe(0);
});

test("signed out: the page is kept through sign-in, then saved on a click", async ({
  browser,
  isMobile,
}) => {
  // Sign-in is limited to five a minute, and the shell specs need their share.
  test.skip(isMobile, "desktop only: saves sign-in attempts");
  const context = await browser.newContext({
    baseURL: APP,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  const popup = await openFromSite(page, { type: "capture:page", payload: payload() });
  await expect(popup.getByRole("link", { name: "Sign in to save" })).toBeVisible();
  await expect(popup.getByRole("button", { name: "Save job" })).toHaveCount(0);
  await expectNoAxeViolations(popup);

  await popup.getByRole("link", { name: "Sign in to save" }).click();
  await popup.getByLabel("Email").fill(E2E.ownerEmail);
  await popup.getByLabel("Password").fill(E2E.ownerPassword);
  await popup.getByRole("button", { name: "Sign in" }).click();
  await expect(popup).toHaveURL(/\/capture$/);
  await expect(popup.getByText(`${SITE}/post/1`)).toBeVisible();
  expect(await jobCount()).toBe(0);
  await popup.getByRole("button", { name: "Save job" }).click();
  await expect(popup).toHaveURL(/\/jobs\/[0-9a-f-]{36}/);
  await context.close();
});

test("the capture page refuses to be framed", async ({ request }) => {
  const response = await request.get("/capture");
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["content-security-policy"]).toBe("frame-ancestors 'none'");
});

test("settings installs the bookmark, and the bookmark itself delivers a page", async ({
  page,
}, info) => {
  await page.goto("/settings/capture");
  const link = page.getByRole("link", { name: /^Send to / });
  await expect(link).toHaveAttribute("href", /^javascript:/);
  const href = (await link.getAttribute("href")) ?? "";
  await link.click();
  await expect(page.getByText("Use it from a job page, not from here.")).toBeVisible();
  await expect(page).toHaveURL(/settings.capture$/);
  await expectNoAxeViolations(page);
  await shot(page, "settings-capture", info.project.name);

  await page.context().route(`${SITE}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<title>Frontend Engineer</title><p>${TEXT}</p>`,
    }),
  );
  await page.goto(`${SITE}/post/2`);
  const popup = page.waitForEvent("popup");
  await page.evaluate(decodeURIComponent(href.slice("javascript:".length)));
  const capture = await popup;
  await expect(capture.getByText(`${SITE}/post/2`)).toBeVisible();
  await expect(capture.getByText(`${String(TEXT.length)} characters`)).toBeVisible();
});

for (const confirm of [false, true]) {
  test(`an unchecked address ${confirm ? "links its lead once confirmed" : "leaves the lead alone"}`, async ({
    page,
  }) => {
    await sql(
      `insert into job_leads (owner_id, source, external_id, url, title)
         select id, 'email_linkedin', 'f1', '${SITE}/post/1', 'Frontend Engineer' from "user"`,
    );
    await page.goto(fragment(payload()));
    if (confirm) await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Save job" }).click();
    await expect(page).toHaveURL(/jobs.[0-9a-f-]{36}/);
    const [lead] = await sql<{ status: string }>("select status from job_leads");
    expect(lead?.status).toBe(confirm ? "promoted" : "new");
  });
}
