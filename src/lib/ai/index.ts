import "server-only";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { createAiClient } from "./client";
import type { AiClient } from "./types";

let cached: AiClient | undefined;

/** The app's AI client: Groq when a key is set, the fake provider otherwise (or AI_PROVIDER=fake). */
export function getAiClient(): AiClient {
  cached ??= createAiClient({
    db: getDb(),
    provider: env.AI_PROVIDER,
    apiKey: env.GROQ_API_KEY,
  });
  return cached;
}
