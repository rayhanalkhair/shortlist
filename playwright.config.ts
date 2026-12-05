import { defineConfig, devices } from "@playwright/test";
import { E2E } from "./e2e/env";

const url = `http://localhost:${String(E2E.appPort)}`;

/**
 * E2E runs the production build against a throwaway in-memory Postgres and the fake AI provider
 * (scripts/e2e-db.ts). No real keys, no real database, no network.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  // Reduced motion turns the dialog fades off, so axe checks finished colours, not mid-animation ones.
  use: { baseURL: url, trace: "retain-on-failure", contextOptions: { reducedMotion: "reduce" } },
  webServer: [
    {
      command: "pnpm e2e:db",
      port: E2E.dbPort,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `pnpm build && pnpm start --port ${String(E2E.appPort)}`,
      url,
      reuseExistingServer: false,
      timeout: 300_000,
      env: { ...E2E.env },
    },
  ],
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/owner.json" },
      dependencies: ["setup"],
      testIgnore: /auth\.setup\.ts/,
    },
    {
      name: "phone",
      use: { ...devices["Pixel 7"], storageState: "e2e/.auth/owner.json" },
      dependencies: ["setup"],
      testIgnore: /auth\.setup\.ts/,
    },
  ],
});
