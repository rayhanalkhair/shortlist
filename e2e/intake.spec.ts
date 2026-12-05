import { expect, test } from "@playwright/test";
import { E2E } from "./env";
import { cleanIntake, deliver, shot } from "./support";

/**
 * The P3a loop (plan 9.6): alert mail → lead → ranking → capture with the bookmark → job, with the
 * lead linked to it. The mail enters at the Gmail seam (there is no webhook to sign), and both the
 * mail and the "LinkedIn" page are invented and served by the test. No real site is visited.
 */
const POSTING = "https://www.linkedin.com/jobs/view/frontend-engineer-at-acme-4001/";
const TEXT =
  "Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React and keep it fast.";

test.beforeEach(cleanIntake);
test.afterAll(cleanIntake);

test("an alert becomes a lead, is ranked, captured and saved as its job", async ({
  page,
}, info) => {
  await deliver({
    id: "loop-1",
    subject: "1 new job",
    html: `<a href="https://www.linkedin.com/comm/jobs/view/4001?trackingId=abc">Frontend Engineer</a> Acme`,
  });

  await page.goto("/leads");
  await page.getByRole("button", { name: "Read now: 1 new job" }).click();
  await expect(page.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible();
  await page.getByRole("button", { name: "Rank new leads (1)" }).click();
  await expect(page.getByText("The title matches what you are looking for.")).toBeVisible();

  await page.goto("/settings/capture");
  const link = page.getByRole("link", { name: /^Send to / });
  await expect(link).toHaveAttribute("href", /^javascript:/);
  const code = decodeURIComponent(
    ((await link.getAttribute("href")) ?? "").slice("javascript:".length),
  );
  expect(code).toContain(`http://localhost:${String(E2E.appPort)}`);

  // Every request to the "job site" is answered here, so nothing leaves the machine.
  await page.context().route("https://www.linkedin.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<title>Frontend Engineer | Acme</title><main>${TEXT}</main>`,
    }),
  );
  await page.goto(POSTING);
  const popup = page.waitForEvent("popup");
  await page.evaluate(code);
  const capture = await popup;
  await expect(capture.getByText(POSTING)).toBeVisible();
  await capture.getByRole("button", { name: "Save job" }).click();
  await expect(capture).toHaveURL(/\/jobs\/[0-9a-f-]{36}/);
  const job = new URL(capture.url()).pathname;

  await page.goto(`http://localhost:${String(E2E.appPort)}/leads?status=promoted`);
  await expect(page.getByRole("link", { name: "Open job" })).toHaveAttribute("href", job);
  await shot(page, "intake-saved", info.project.name);
});
