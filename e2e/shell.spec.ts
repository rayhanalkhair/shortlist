import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { E2E } from "./env";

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

/** On a phone the sidebar is a drawer behind the "Toggle Sidebar" button. */
async function openSidebarOnPhone(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole("button", { name: "Toggle Sidebar" }).click();
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a protected page redirects to the sign-in page", async ({ page }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("an empty form names what is missing", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Enter your email.")).toBeVisible();
    await expect(page.getByText("Enter your password.")).toBeVisible();
    await expectNoAxeViolations(page);
  });

  // Sign-in is throttled to 5 attempts a minute, so the attempts are spent sparingly: desktop only.
  test("a wrong password shows an error and stays on the page", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop only: saves sign-in attempts");
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(E2E.ownerEmail);
    await page.getByLabel("Password").fill("not-the-right-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "The email or password is not right." }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expectNoAxeViolations(page);
  });
});

test.describe("signed in", () => {
  test("the AI usage popover shows each model", async ({ page, isMobile }) => {
    await page.goto("/profile");
    await openSidebarOnPhone(page, isMobile);
    await page.getByRole("button", { name: "AI ready" }).click();
    const small = page.getByRole("meter", { name: "gpt-oss-20b" });
    await expect(small).toBeVisible();
    await expect(page.getByRole("meter", { name: "gpt-oss-120b" })).toBeVisible();
    await expect(small).toHaveAttribute("aria-valuenow", "0");
    await expectNoAxeViolations(page);
  });

  test("the language switch changes the interface and the choice sticks", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/profile");
    await openSidebarOnPhone(page, isMobile);
    await page.getByRole("button", { name: /^Language: English/ }).click();
    await expect(page.getByRole("link", { name: "Profil", exact: true })).toBeVisible();
    await page.reload();
    await openSidebarOnPhone(page, isMobile);
    await expect(page.getByRole("link", { name: "Profil", exact: true })).toBeVisible();
    await page.getByRole("button", { name: /^Bahasa: Bahasa Indonesia/ }).click();
    await expect(page.getByRole("link", { name: "Profile", exact: true })).toBeVisible();
  });

  test("on a phone the navigation is a drawer", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone only");
    await page.goto("/profile");
    await expect(page.getByRole("link", { name: "Profile", exact: true })).toBeHidden();
    await openSidebarOnPhone(page, isMobile);
    await expect(page.getByRole("link", { name: "Profile", exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("sign out returns to the sign-in page and locks the app again", async ({
    page,
    isMobile,
  }) => {
    // Use a throwaway session so the shared one stays valid for the other specs.
    await page.context().clearCookies();
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(E2E.ownerEmail);
    await page.getByLabel("Password").fill(E2E.ownerPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page
        .getByRole("link", { name: "Profile", exact: true })
        .or(page.getByRole("button", { name: "Toggle Sidebar" }))
        .first(),
    ).toBeVisible();
    await openSidebarOnPhone(page, isMobile);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});
