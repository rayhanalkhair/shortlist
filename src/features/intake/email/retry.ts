import { and, asc, eq, inArray, lt } from "drizzle-orm";
import type { AiClient } from "@/lib/ai/types";
import { inboundEmails } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { extractEmail, MAX_ATTEMPTS } from "./extract";

export const RUN_MAX = 20;

export interface RetryStats {
  extracted: number;
  failed: number;
  deferred: number;
}

/**
 * Every mail still waiting (`received`, or `failed` with tries left) gets one try per run, oldest
 * first. Used by the cron and "Run now" (phase 10). A limit ends the run: the rest would meet it too.
 */
export async function retryEmails(
  db: Db,
  ai: AiClient,
  ownerId: string,
  max = RUN_MAX,
  stop: () => boolean = () => false,
): Promise<RetryStats> {
  const waiting = await db
    .select({ id: inboundEmails.id })
    .from(inboundEmails)
    .where(
      and(
        eq(inboundEmails.ownerId, ownerId),
        inArray(inboundEmails.status, ["received", "failed"]),
        lt(inboundEmails.attempts, MAX_ATTEMPTS),
      ),
    )
    // New before failed, then fewest tries, so one bad mail cannot stand in front of the others.
    .orderBy(
      asc(inboundEmails.status),
      asc(inboundEmails.attempts),
      asc(inboundEmails.receivedAt),
      asc(inboundEmails.id),
    )
    .limit(max);
  const stats: RetryStats = { extracted: 0, failed: 0, deferred: 0 };
  for (const { id } of waiting) {
    if (stop()) break;
    const outcome = await extractEmail(db, ai, ownerId, id);
    if (outcome.status === "skipped") continue;
    stats[outcome.status] += 1;
    if (outcome.status === "deferred" && outcome.limit) break;
  }
  return stats;
}
