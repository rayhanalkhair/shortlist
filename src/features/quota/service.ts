import { AI_MODELS, GROQ_LIMITS } from "@/config/ai";
import { nextUtcMidnight, readUsage } from "@/lib/ai/quota";
import type { Db } from "@/lib/db/types";

export interface ModelUsage {
  model: string;
  tokensToday: number;
  callsToday: number;
  tokensLastMinute: number;
  limits: { tokensPerDay: number; tokensPerMinute: number };
  /** ISO time the daily counter resets (00:00 UTC = 07:00 WIB). */
  resetsAt: string;
}

/**
 * Usage per model for the header (S8). Counted the same way as the guard: across every owner,
 * because the limit belongs to the organisation. Read-only; callers must be owner-guarded.
 */
export async function getQuotaUsage(db: Db, now: Date = new Date()): Promise<ModelUsage[]> {
  const models = [AI_MODELS.small, AI_MODELS.large];
  return Promise.all(
    models.map(async (model) => {
      const usage = await readUsage(db, model, now);
      return {
        model,
        tokensToday: usage.dayTokens,
        callsToday: usage.dayCalls,
        tokensLastMinute: usage.minuteTokens,
        limits: {
          tokensPerDay: GROQ_LIMITS.tokensPerDay,
          tokensPerMinute: GROQ_LIMITS.tokensPerMinute,
        },
        resetsAt: nextUtcMidnight(now).toISOString(),
      };
    }),
  );
}
