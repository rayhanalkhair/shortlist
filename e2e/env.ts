/** Test-only configuration shared by the E2E database script and the Playwright config. */
// Below 49152: Windows reserves blocks of the dynamic range, which once covered the old port.
const dbPort = 15432;
const appPort = 3100;
const ownerEmail = "owner@example.test";

export const E2E = {
  dbPort,
  appPort,
  ownerEmail,
  /** Exists only inside the throwaway database; never a real credential. */
  ownerPassword: "e2e-only-password-123",
  env: {
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${String(dbPort)}/postgres`,
    BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-0123456789",
    BETTER_AUTH_URL: `http://localhost:${String(appPort)}`,
    OWNER_EMAIL: ownerEmail,
    AI_PROVIDER: "fake",
    FEEDS_PROVIDER: "fake",
    /** Test-only; protects nothing outside the throwaway run. */
    CRON_SECRET: "e2e-only-cron-secret-0123456789abcdef",
    // One backend behind the socket: a single connection keeps transactions from interleaving.
    DB_POOL_MAX: "1",
  },
} as const;
