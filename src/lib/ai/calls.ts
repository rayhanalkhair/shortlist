import { eq } from "drizzle-orm";
import { aiCalls, type AiFeature } from "@/lib/db/schema";
import type { Db } from "@/lib/db/types";

export interface ReserveArgs {
  ownerId: string;
  feature: AiFeature;
  targetId: string | null;
  provider: string;
  model: string;
  promptVersion: string;
  estTokens: number;
  /** Audio features only: the estimated seconds of audio. */
  audioSeconds?: number;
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
  /** Audio features: the measured seconds, replacing the estimate. */
  audioSeconds?: number;
}

/**
 * Inserts the `pending` row. ONLY `reserveWithQuota` (quota.ts) may call this, inside its
 * lock-and-check transaction; a test fails if anything else imports it. The partial unique index
 * `ai_calls_pending_claim` makes the insert the claim: a second pending call for the same owner,
 * feature and target throws a unique violation, which the guard maps to `conflict`.
 */
export async function insertPending(
  db: Pick<Db, "insert">,
  args: ReserveArgs,
  createdAt: Date,
): Promise<string> {
  const [row] = await db
    .insert(aiCalls)
    .values({ ...args, status: "pending", createdAt })
    .returning({ id: aiCalls.id });
  if (!row) throw new Error("ai_calls insert returned no row");
  return row.id;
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
      ...(args.audioSeconds !== undefined && { audioSeconds: args.audioSeconds }),
    })
    .where(eq(aiCalls.id, id));
}
