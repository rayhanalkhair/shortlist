import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { GmailError, type MailSource } from "./gmail";
import { ingestEmail, knownMessageIds } from "./ingest";

/** New messages read in one run; the rest wait for the next one. */
export const SYNC_MAX = 20;

export interface SyncStats {
  received: number;
  ignored: number;
  failed: number;
}

/** Reads the messages not stored yet. One that cannot be read does not stop the others. */
export async function syncMailbox(
  db: Db,
  ownerId: string,
  source: MailSource,
): Promise<Result<SyncStats>> {
  const stats: SyncStats = { received: 0, ignored: 0, failed: 0 };
  let ids: string[];
  try {
    ids = await source.list();
  } catch (error) {
    if (error instanceof GmailError) return fail("upstream", error.message);
    throw error;
  }
  const known = await knownMessageIds(db, ownerId, ids);
  // Oldest first, so a backlog drains in order.
  const fresh = ids.filter((id) => !known.has(id)).reverse();
  for (const id of fresh.slice(0, SYNC_MAX)) {
    try {
      const outcome = await ingestEmail(db, ownerId, await source.get(id));
      if (outcome !== "duplicate") stats[outcome] += 1;
    } catch (error) {
      if (!(error instanceof GmailError)) throw error;
      stats.failed += 1;
    }
  }
  return ok(stats);
}
