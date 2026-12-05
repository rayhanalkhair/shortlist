import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { jobLeads } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import type { PrefsValues } from "../prefs/schema";
import { excludedBy } from "./prefilter";

const PAGE = 500;

/**
 * Unranked leads the preferences keep, newest first, up to `want`. The filter runs before any limit:
 * newer leads it skips must not hide older ones it keeps. The posting text is loaded only when a
 * keyword could be in it.
 */
export async function unrankedEligible(db: Db, ownerId: string, prefs: PrefsValues, want: number) {
  const found = [];
  for (let offset = 0; found.length < want; offset += PAGE) {
    const rows = await db
      .select({
        id: jobLeads.id,
        title: jobLeads.title,
        company: jobLeads.company,
        location: jobLeads.location,
        snippet: jobLeads.snippet,
        description: prefs.excludeKeywords.length > 0 ? jobLeads.description : sql<null>`null`,
      })
      .from(jobLeads)
      .where(
        and(
          eq(jobLeads.ownerId, ownerId),
          eq(jobLeads.status, "new"),
          isNull(jobLeads.triageScore),
        ),
      )
      .orderBy(desc(jobLeads.createdAt), desc(jobLeads.id))
      .limit(PAGE)
      .offset(offset);
    found.push(...rows.filter((lead) => !excludedBy(lead, prefs)));
    if (rows.length < PAGE) break;
  }
  return found.slice(0, want);
}
