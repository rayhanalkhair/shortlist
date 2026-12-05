import { expect, test as setup } from "@playwright/test";
import { E2E } from "./env";

/** Sign in once through the real form and keep the session for the other specs. */
setup("sign in as the owner", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E.ownerEmail);
  await page.getByLabel("Password").fill(E2E.ownerPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.context().storageState({ path: "e2e/.auth/owner.json" });
});
