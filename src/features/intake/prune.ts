import { and, eq, inArray, isNotNull, lt, or } from "drizzle-orm";
import { jobLeads } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";

const DAY_MS = 86_400_000;
export const DISMISSED_DAYS = 30;
export const NEW_DAYS = 60;
/**
 * A posting a source listed this recently is not deleted: the next run would only bring it back,
 * and a dismissed one would return as new.
 */
export const LISTED_DAYS = 7;

/**
 * Keeps the leads table bounded (spec §12). Closed postings go; old dismissed and untouched leads go
 * once no source lists them; saved leads keep their row without the posting text.
 */
export async function pruneLeads(db: Db, ownerId: string, now: Date): Promise<number> {
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const mine = eq(jobLeads.ownerId, ownerId);
  const old = (status: "new" | "dismissed", days: number) =>
    and(
      eq(jobLeads.status, status),
      lt(jobLeads.createdAt, before(days)),
      lt(jobLeads.lastSeenAt, before(LISTED_DAYS)),
    );
  const gone = await db
    .delete(jobLeads)
    .where(
      and(
        mine,
        or(
          and(inArray(jobLeads.status, ["new", "dismissed"]), lt(jobLeads.expiresAt, now)),
          old("dismissed", DISMISSED_DAYS),
          old("new", NEW_DAYS),
        ),
      ),
    )
    .returning({ id: jobLeads.id });
  await db
    .update(jobLeads)
    .set({ description: null })
    .where(
      and(
        mine,
        isNotNull(jobLeads.description),
        or(
          eq(jobLeads.status, "promoted"),
          and(eq(jobLeads.status, "dismissed"), lt(jobLeads.createdAt, before(DISMISSED_DAYS))),
        ),
      ),
    );
  return gone.length;
}
