import { and, eq } from "drizzle-orm";
import { jobLeads, searchPrefs } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { ok, type Result } from "@/lib/result";
import type { PrefsValues } from "./schema";

const EMPTY: PrefsValues = {
  targetTitles: [],
  locations: [],
  remoteOk: false,
  minSalary: null,
  minSalaryCurrency: null,
  excludeKeywords: [],
};

export async function getPrefs(db: Db, ownerId: string): Promise<PrefsValues> {
  const [row] = await db.select().from(searchPrefs).where(eq(searchPrefs.ownerId, ownerId));
  if (!row) return EMPTY;
  const { targetTitles, locations, remoteOk, minSalary, minSalaryCurrency, excludeKeywords } = row;
  return { targetTitles, locations, remoteOk, minSalary, minSalaryCurrency, excludeKeywords };
}

/**
 * One row per owner. The form sends everything, so a field left empty is cleared. A change drops the
 * scores of new leads: they were given for other preferences, and the next ranking redoes them.
 */
export async function savePrefs(
  db: Db,
  ownerId: string,
  values: PrefsValues,
): Promise<Result<{ saved: true }>> {
  const same = (a: PrefsValues) =>
    JSON.stringify([
      a.targetTitles,
      a.locations,
      a.remoteOk,
      a.minSalary,
      a.minSalaryCurrency,
      a.excludeKeywords,
    ]);
  const changed = same(await getPrefs(db, ownerId)) !== same(values);
  const row = { ...values, updatedAt: new Date() };
  await db
    .insert(searchPrefs)
    .values({ ownerId, ...row })
    .onConflictDoUpdate({ target: searchPrefs.ownerId, set: row });
  if (changed) {
    await db
      .update(jobLeads)
      .set({ triageScore: null, triageReason: null })
      .where(and(eq(jobLeads.ownerId, ownerId), eq(jobLeads.status, "new")));
  }
  return ok({ saved: true });
}
