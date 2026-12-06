import "server-only";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { createAiClient } from "./client";
import type { FullAiClient } from "./types";

let cached: FullAiClient | undefined;

/**
 * The app's AI client: Groq when a key is set. Without a key, development and tests get the fake
 * provider; a production build gets it only with AI_PROVIDER=fake, and otherwise fails closed.
 */
export function getAiClient(): FullAiClient {
  cached ??= createAiClient({
    db: getDb(),
    provider: env.AI_PROVIDER,
    apiKey: env.GROQ_API_KEY,
    production: process.env.NODE_ENV === "production",
  });
  return cached;
}
