import type { AiFeature } from "@/lib/db/schema/ai-calls";

/** Groq's free catalog changes; model ids live only here. */
export const AI_MODELS = {
  small: "openai/gpt-oss-20b",
  large: "openai/gpt-oss-120b",
} as const;

export type ReasoningEffort = "low" | "medium" | "high";

export interface FeatureConfig {
  model: string;
  maxOutputTokens: number;
  reasoningEffort: ReasoningEffort;
  /** Runs without a person waiting: the quota guard caps it and makes it yield (D11). */
  background?: boolean;
}

/**
 * Per-feature model and budget (spec §5.1). The prompt version is not here: each feature's
 * `prompt.ts` owns `PROMPT_VERSION` and passes it with the call.
 */
export const AI_FEATURES: Record<AiFeature, FeatureConfig> = {
  import: { model: AI_MODELS.large, maxOutputTokens: 2500, reasoningEffort: "low" },
  parse_job: { model: AI_MODELS.small, maxOutputTokens: 1500, reasoningEffort: "low" },
  fit: { model: AI_MODELS.small, maxOutputTokens: 1200, reasoningEffort: "low" },
  tailor: { model: AI_MODELS.large, maxOutputTokens: 2000, reasoningEffort: "low" },
  critic: { model: AI_MODELS.large, maxOutputTokens: 1500, reasoningEffort: "low" },
  cover_letter: { model: AI_MODELS.large, maxOutputTokens: 1200, reasoningEffort: "low" },
  star_draft: { model: AI_MODELS.large, maxOutputTokens: 1500, reasoningEffort: "low" },
  questions: { model: AI_MODELS.large, maxOutputTokens: 2500, reasoningEffort: "low" },
  mock_turn: { model: AI_MODELS.large, maxOutputTokens: 1500, reasoningEffort: "low" },
  mock_summary: { model: AI_MODELS.large, maxOutputTokens: 1000, reasoningEffort: "low" },
  why_answers: { model: AI_MODELS.large, maxOutputTokens: 1000, reasoningEffort: "low" },
  lead_extract: {
    model: AI_MODELS.small,
    maxOutputTokens: 1200,
    reasoningEffort: "low",
    background: true,
  },
  triage: {
    model: AI_MODELS.small,
    maxOutputTokens: 1000,
    reasoningEffort: "low",
    background: true,
  },
};

/**
 * Groq free-tier limits, per model and per organisation (spec §5; confirm in the Groq console).
 * Deliberately a little under the real numbers: the guard only sees calls logged in our database.
 */
export const GROQ_LIMITS = {
  /** One request may not be bigger than this (the 8K tokens/minute window leaves some slack). */
  maxRequestTokens: 7_200,
  tokensPerMinute: 8_000,
  requestsPerMinute: 30,
  tokensPerDay: 190_000,
  requestsPerDay: 950,
} as const;

/**
 * What background work may take of a model's limits (D11): a share of the day, and at most 40% of
 * the tokens-per-minute window at any time. Interactive calls get whatever is left of the day.
 */
export const BACKGROUND_LIMITS = {
  tokensPerDay: 40_000,
  tokensPerMinute: GROQ_LIMITS.tokensPerMinute * 0.4,
} as const;

/**
 * Vercel function duration for pages and actions that call AI (spec: verify the Hobby limit).
 * Next reads `export const maxDuration = 60` as a literal in each route segment file, so segments
 * repeat the number; this constant keeps the provider timeout below it.
 */
export const AI_MAX_DURATION_SECONDS = 60;

/**
 * A `pending` ai_calls row older than this belongs to a call that died (function killed, crash).
 * The guard closes it as `abandoned` so it cannot block retries or count against the quota forever.
 * Longer than the platform's hard limit, so a live call is never reaped.
 */
export const AI_PENDING_STALE_MS = (AI_MAX_DURATION_SECONDS + 30) * 1000;

/** Abort the provider call before the platform kills the function. */
export const AI_PROVIDER_TIMEOUT_MS = (AI_MAX_DURATION_SECONDS - 10) * 1000;
