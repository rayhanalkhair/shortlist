import { eq } from "drizzle-orm";
import { aiCalls, type AiFeature } from "@/lib/db/schema";
import { isUniqueViolation } from "@/lib/db/errors";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";

export interface ReserveArgs {
  ownerId: string;
  feature: AiFeature;
  targetId: string | null;
  provider: string;
  model: string;
  promptVersion: string;
  estTokens: number;
}

type FinalStatus = Exclude<(typeof aiCalls.$inferSelect)["status"], "pending">;

export interface FinishArgs {
  status: FinalStatus;
  errorCode?: string;
  latencyMs?: number;
  finishReason?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

/**
 * Writes the `pending` row before the provider is called. The partial unique index
 * `ai_calls_pending_claim` makes this the claim: a second pending call for the same owner,
 * feature and target is refused with `conflict` instead of starting a duplicate.
 */
export async function reserveCall(db: Db, args: ReserveArgs): Promise<Result<{ id: string }>> {
  try {
    const [row] = await db
      .insert(aiCalls)
      .values({ ...args, status: "pending" })
      .returning({ id: aiCalls.id });
    if (!row) throw new Error("ai_calls insert returned no row");
    return ok({ id: row.id });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail("conflict", "This is already being processed. Wait for it to finish.");
    }
    throw error;
  }
}

/** Turns a pending row into its final state. Never leaves a row pending after a call ends. */
export async function finishCall(db: Db, id: string, args: FinishArgs): Promise<void> {
  await db
    .update(aiCalls)
    .set({
      status: args.status,
      errorCode: args.errorCode ?? null,
      latencyMs: args.latencyMs ?? null,
      finishReason: args.finishReason ?? null,
      inputTokens: args.inputTokens ?? null,
      outputTokens: args.outputTokens ?? null,
      totalTokens: args.totalTokens ?? null,
    })
    .where(eq(aiCalls.id, id));
}
