import { and, asc, eq } from "drizzle-orm";
import type { AiClient } from "@/lib/ai/types";
import { jobLeads, skills } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { ok, type Result } from "@/lib/result";
import { getPrefs } from "../prefs/service";
import { unrankedEligible } from "./candidates";
import { buildTriageInput, PROMPT_VERSION, TRIAGE_BATCH, TRIAGE_SYSTEM_PROMPT } from "./prompt";
import { TriageResult } from "./schema";

export const REASON_MAX = 140;
/** The most "still waiting" counts up to. */
const COUNTED = 500;

export interface TriageStats {
  scored: number;
  /** Leads that passed the code filter and still have no score. */
  waiting: number;
}

/**
 * Ranks one batch of unranked leads, newest first. A background call (D11): a `limit` or a running
 * twin comes back as an error and the leads simply stay unranked.
 */
export async function triageLeads(
  db: Db,
  ai: AiClient,
  ownerId: string,
): Promise<Result<TriageStats>> {
  const prefs = await getPrefs(db, ownerId);
  const eligible = await unrankedEligible(db, ownerId, prefs, COUNTED);
  const batch = eligible.slice(0, TRIAGE_BATCH);
  if (batch.length === 0) return ok({ scored: 0, waiting: 0 });

  const known = await db
    .select({ name: skills.name })
    .from(skills)
    .where(eq(skills.ownerId, ownerId))
    .orderBy(asc(skills.name));
  const generated = await ai.generate({
    feature: "triage",
    ownerId,
    // One ranking at a time per owner.
    targetId: ownerId,
    promptVersion: PROMPT_VERSION,
    system: TRIAGE_SYSTEM_PROMPT,
    input: buildTriageInput(
      prefs,
      known.map((s) => s.name),
      batch,
    ),
    schema: TriageResult,
  });
  if (!generated.ok) return generated;

  const byAlias = new Map(batch.map((lead, i) => [`j${String(i + 1)}`, lead.id]));
  let scored = 0;
  for (const entry of generated.data.results) {
    const alias = entry.lead.replace(/[[\]\s]/g, "");
    const id = byAlias.get(alias);
    if (!id) continue;
    byAlias.delete(alias);
    const reason = entry.reason.replaceAll("\u0000", "").replace(/\s+/g, " ").trim();
    await db
      .update(jobLeads)
      .set({
        triageScore: Math.min(100, Math.max(0, Math.round(entry.score))),
        triageReason: reason.slice(0, REASON_MAX) || null,
      })
      .where(and(eq(jobLeads.id, id), eq(jobLeads.ownerId, ownerId)));
    scored += 1;
  }
  return ok({ scored, waiting: eligible.length - scored });
}
