import { expect, test, type Page } from "@playwright/test";
import { E2E } from "./env";
import { expectNoAxeViolations, shot, sql } from "./support";

/**
 * Voice answers and spoken questions (S21), against the fake AI. Chromium supplies a fake
 * microphone (a steady beep) and answers the permission prompt, so the real recorder, upload route
 * and fake transcriber all run. Nothing here uses a real recording or a real key.
 */
test.use({
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
  permissions: ["microphone"],
});

const BULLET = "Built a design system in React and TypeScript.";
const POST = `Frontend Engineer at Acme, Jakarta, hybrid. You will build the web app in React.
GraphQL is a plus. Practise the interview with care.`;
/** What the fake transcriber hears (src/lib/ai/adapters/fake.ts). */
const HEARD = "At my last job I cut the report page load time from nine seconds to two";

const clean = () =>
  sql(
    ...[
      "mock_turns",
      "mock_sessions",
      "interview_question_sets",
      "star_stories",
      "application_answers",
      "fit_assessments",
      "jobs",
      "profile_items",
      "skills",
      "profile",
      "ai_calls",
    ].map((table) => `delete from ${table}`),
  );

test.beforeEach(clean);
test.afterAll(clean);

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const voice = (page: Page) => page.getByRole("region", { name: "Voice" });
const answerBox = (page: Page) => page.getByRole("textbox", { name: "Your answer" });

async function startInterview(page: Page, afterOpen?: () => Promise<void>) {
  await sql(
    `insert into profile (owner_id, full_name)
     select id, 'Ana Putri' from "user" where email = '${E2E.ownerEmail}'`,
    `insert into profile_items (owner_id, kind, title, org, is_current, bullets)
     select id, 'experience', 'Frontend Engineer', 'Acme', true,
       '[{"id":"00000000-0000-4000-8000-000000000001","text":"${BULLET}"}]'::jsonb
     from "user" where email = '${E2E.ownerEmail}'`,
  );
  await page.goto("/jobs/new");
  await page.getByRole("textbox", { name: "Job post text" }).fill(POST);
  await button(page, "Read job").click();
  await expect(page.getByRole("heading", { level: 1, name: "Frontend Engineer" })).toBeVisible();
  const jobUrl = page.url().split("?")[0] ?? "";
  await page.goto(`${jobUrl}/prep`);
  await button(page, "Write likely questions").click();
  await page.getByRole("link", { name: "Practise a mock interview" }).click();
  await afterOpen?.();
  await button(page, "Start interview").click();
  await expect(page.getByText("Question 1 of 10")).toBeVisible();
  await expect(voice(page)).toBeVisible();
}

test("hear the question and answer by voice, then fix the transcript and get feedback", async ({
  page,
}, info) => {
  await startInterview(page);
  await expect(voice(page).getByText("Up to 2 minutes", { exact: false })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "voice-idle", info.project.name);

  // Spoken question: the fake provider returns a short silent clip; the button toggles and ends.
  const hear = button(page, "Hear the question");
  await hear.focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Stop the audio").or(button(page, "Hear the question"))).toBeVisible();
  await expect
    .poll(async () => (await sql("select status from ai_calls where feature = 'tts'")).length)
    .toBe(1);
  await expect(button(page, "Hear the question")).toBeVisible({ timeout: 10_000 });

  // Recording: from the keyboard, focus goes to Stop, the timer shows, motion stays off.
  const record = button(page, "Record answer");
  await record.focus();
  await page.keyboard.press("Enter");
  const stop = button(page, "Stop recording");
  await expect(stop).toBeFocused();
  await expect(
    voice(page)
      .getByRole("status")
      .filter({ hasText: /Recording\./ }),
  ).toBeVisible();
  const dot = page.getByTestId("recording-dot");
  await expect(dot).toBeVisible();
  expect(await dot.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await expectNoAxeViolations(page);
  await shot(page, "voice-recording", info.project.name);
  await page.waitForTimeout(1500);
  await page.keyboard.press("Enter");

  // The words arrive in the answer box, editable, and focus moves there.
  await expect(answerBox(page)).toHaveValue(new RegExp(HEARD));
  await expect(answerBox(page)).toBeFocused();
  await expect(voice(page).getByText("Your words are in the answer box.")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "voice-transcript", info.project.name);

  // Only the length and the quota are recorded, never the words.
  const [row] = await sql<{ audio_seconds: number; status: string }>(
    "select audio_seconds, status from ai_calls where feature = 'stt'",
  );
  expect(row?.status).toBe("ok");
  expect(row?.audio_seconds).toBeGreaterThan(0);

  await answerBox(page).fill(`${HEARD}. I also led the migration.`);
  await button(page, "Get feedback").click();
  await expect(page.getByRole("heading", { name: "Feedback" })).toBeFocused();
  // The follow-up question is its own question: it has its own voice panel.
  await button(page, "Next question").click();
  await expect(voice(page)).toBeVisible();
  await expect(answerBox(page)).toHaveValue("");
});

test("a recording is added after what was already typed", async ({ page }) => {
  await startInterview(page);
  await answerBox(page).fill("First part.");
  await button(page, "Record answer").click();
  await expect(button(page, "Stop recording")).toBeFocused();
  await page.waitForTimeout(1200);
  await page.keyboard.press("Enter");
  await expect(answerBox(page)).toHaveValue(new RegExp(`^First part\\. ${HEARD}`));
});

test("sending and transcribing are announced, and a server error leaves typing open", async ({
  page,
}, info) => {
  await startInterview(page);
  await page.route("**/api/mock/*/audio", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "upstream",
          message: "Voice is unavailable right now. You can type instead.",
        },
      }),
    });
  });
  await button(page, "Record answer").click();
  await expect(button(page, "Stop recording")).toBeFocused();
  await page.waitForTimeout(1200);
  await page.keyboard.press("Enter");
  await expect(
    voice(page)
      .getByRole("status")
      .filter({ hasText: /Sending the recording|Turning your voice into text/ }),
  ).toBeVisible();
  await expectNoAxeViolations(page);
  await expect(
    page.getByRole("alert").filter({ hasText: "Voice is unavailable right now." }),
  ).toBeVisible();
  await expect(button(page, "Record again")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "voice-error", info.project.name);
  await answerBox(page).fill("I typed it instead.");
  await expect(answerBox(page)).toHaveValue("I typed it instead.");
});

test("a recording that is too short is refused before it is sent", async ({ page }) => {
  await startInterview(page);
  let sent = 0;
  await page.route("**/api/mock/*/audio", (route) => {
    sent += 1;
    return route.abort();
  });
  await button(page, "Record answer").click();
  await expect(button(page, "Stop recording")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "too short" })).toBeVisible();
  expect(sent).toBe(0);
});

test("a blocked microphone says how to allow it", async ({ page }, info) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("blocked", "NotAllowedError"));
  });
  await startInterview(page);
  await button(page, "Record answer").click();
  await expect(page.getByRole("alert").filter({ hasText: "microphone is blocked" })).toBeVisible();
  await expect(button(page, "Record again")).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "voice-denied", info.project.name);
  // Typing still works.
  await answerBox(page).fill("Typed.");
  await expect(answerBox(page)).toHaveValue("Typed.");
});

test("a browser that cannot record says so", async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "MediaRecorder", { value: undefined });
  });
  await startInterview(page);
  await button(page, "Record answer").click();
  await expect(page.getByRole("alert").filter({ hasText: "cannot record audio" })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "voice-unsupported", info.project.name);
});

test("when the spoken question fails the screen says so and the question stays as text", async ({
  page,
}, info) => {
  await startInterview(page);
  await page.route("**/api/mock/*/tts", (route) =>
    route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "upstream", message: "x" } }),
    }),
  );
  const question = page.locator("#question");
  await expect(question).toBeVisible();
  await button(page, "Hear the question").click();
  await expect(voice(page).getByText("The audio is not available right now.")).toBeVisible();
  await expect(question).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, "voice-tts-failed", info.project.name);
});

test("typing while recording is kept, and a second press while sending does nothing", async ({
  page,
}) => {
  await startInterview(page);
  let sent = 0;
  await page.route("**/api/mock/*/audio", async (route) => {
    sent += 1;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  await button(page, "Record answer").click();
  await expect(button(page, "Stop recording")).toBeFocused();
  // Notes typed in the box while the microphone is open.
  await answerBox(page).click();
  await page.keyboard.type("My notes.");
  // Long enough to be a recording and not a slip of the finger.
  await page.waitForTimeout(1000);
  await button(page, "Stop recording").click();
  // While the recording is on its way, pressing Record again starts nothing.
  const again = button(page, "Record answer");
  await again.click({ force: true });
  await again.click({ force: true });
  // No second recording opens while the first is still being turned into text.
  await page.waitForTimeout(500);
  expect(await button(page, "Stop recording").count()).toBe(0);
  await expect(answerBox(page)).toHaveValue(new RegExp(`^My notes[.] ${HEARD}`), {
    timeout: 15_000,
  });
  expect(sent).toBe(1);
  expect(((await answerBox(page).inputValue()).match(/At my last job/g) ?? []).length).toBe(1);
  await expect(button(page, "Stop recording")).toHaveCount(0);
});

test("hearing the question twice asks the server once", async ({ page }) => {
  await startInterview(page);
  await page.waitForTimeout(0);
  const hear = button(page, "Hear the question");
  await hear.click();
  await expect(hear).toBeVisible({ timeout: 10_000 });
  await hear.click();
  await expect(hear).toBeVisible({ timeout: 10_000 });
  const rows = await sql<{ n: string }>(
    "select count(*)::text as n from ai_calls where feature = 'tts'",
  );
  expect(rows[0]?.n).toBe("1");
});
