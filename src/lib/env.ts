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
    /** Unset → the fake AI provider is used (tests, previews, local runs without a key). */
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
