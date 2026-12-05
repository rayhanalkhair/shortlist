import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { GmailError, type MailSource } from "./gmail";
import { ingestEmail, knownMessageIds, type IncomingMail } from "./ingest";

/** New messages read in one run; the rest wait for the next one. */
export const SYNC_MAX = 20;

export interface SyncStats {
  received: number;
  ignored: number;
  failed: number;
}

const unreadable = (messageId: string): IncomingMail => ({
  messageId,
  from: "",
  envelopeFrom: null,
  senderVerified: false,
  subject: "",
  receivedAt: new Date(),
  text: null,
  html: null,
});

/** Reads the messages not stored yet. One that cannot be read does not stop the others. */
export async function syncMailbox(
  db: Db,
  ownerId: string,
  source: MailSource,
  /** True once the caller has no time left; the rest waits for the next run. */
  stop: () => boolean = () => false,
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
    if (stop()) break;
    try {
      const outcome = await ingestEmail(db, ownerId, await source.get(id));
      if (outcome !== "duplicate") stats[outcome] += 1;
    } catch (error) {
      if (!(error instanceof GmailError)) throw error;
      stats.failed += 1;
      // A message that will never read is recorded, so it does not take a slot on every run.
      if (error.code === "too_large" || error.code === "bad_response") {
        await ingestEmail(db, ownerId, unreadable(id));
      }
    }
  }
  return ok(stats);
}
