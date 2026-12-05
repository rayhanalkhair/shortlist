import { test } from "@playwright/test";

/**
 * Full-page screenshots for a human look at each screen in its main states, desktop and phone.
 * Off by default; run with `SHOTS=1 pnpm e2e --grep screenshots`. Output: test-results/screens/.
 */
test.skip(!process.env.SHOTS, "set SHOTS=1 to capture screenshots");

const ROUTES: { name: string; path: string }[] = [
  { name: "profile", path: "/profile" },
  { name: "import", path: "/profile/import" },
  // Later phases append their routes here.
];

for (const { name, path } of ROUTES) {
  test(`screenshots: ${name}`, async ({ page }, info) => {
    await page.goto(path);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.screenshot({
      path: `test-results/screens/${name}-${info.project.name}.png`,
      fullPage: true,
    });
  });
}

test.describe("screenshots: signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("sign-in", async ({ page }, info) => {
    await page.goto("/sign-in");
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.screenshot({
      path: `test-results/screens/sign-in-${info.project.name}.png`,
      fullPage: true,
    });
  });
});
