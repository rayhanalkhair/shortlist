import "server-only";
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

/**
 * Build fails on missing keys; server secrets cannot reach client code. Set SKIP_ENV_VALIDATION=1
 * only for tooling that must run without secrets (for example a local `next build` check).
 */
export const env = createEnv({
  server: {
    DATABASE_URL: z.url(),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    OWNER_EMAIL: z.email(),
    /**
     * Optional pool size. Leave unset in production. The E2E database (PGlite behind a socket) runs
     * one backend, so E2E sets it to 1 to keep transactions from interleaving.
     */
    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).optional(),
    /** Unset → fake AI in development and tests; a production build refuses AI calls instead. */
    GROQ_API_KEY: z.string().min(1).optional(),
    /** Force a provider. Tests and E2E set "fake"; unset picks by whether a key exists. */
    AI_PROVIDER: z.enum(["groq", "fake"]).optional(),
  },
  client: {},
  experimental__runtimeEnv: {},
  emptyStringAsUndefined: true,
  // Only the exact value "1" skips validation ("0" or "false" must not).
  skipValidation: process.env.SKIP_ENV_VALIDATION === "1",
});
