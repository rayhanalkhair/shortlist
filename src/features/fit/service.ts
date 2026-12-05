import { and, desc, eq } from "drizzle-orm";
import { AI_FEATURES, GROQ_LIMITS } from "@/config/ai";
import { getBank } from "@/features/profile/service";
import { getJob } from "@/features/jobs/service";
import { resolveAliases, type AliasTarget } from "@/lib/ai/aliases";
import { CHARS_PER_TOKEN } from "@/lib/ai/estimate";
import { toGroqSchema } from "@/lib/ai/json-schema";
import type { AiClient } from "@/lib/ai/types";
import { aiCalls, fitAssessments } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { compactProfile, profileHash } from "./compact";
import { buildFitInput, buildJobBlock, PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";
import { FitResult } from "./schema";

export type FitRow = typeof fitAssessments.$inferSelect;

/** Characters left for the profile once everything else in the request is counted. */
function profileBudget(jobBlock: string): number {
  const room = GROQ_LIMITS.maxRequestTokens - AI_FEATURES.fit.maxOutputTokens - 100;
  const fixed =
    SYSTEM_PROMPT.length +
    JSON.stringify(toGroqSchema(FitResult)).length +
    buildFitInput(jobBlock, "").length;
  return Math.max(0, Math.floor(room * CHARS_PER_TOKEN) - fixed);
}

/** Stored evidence: an item id, "itemId/bulletId", or "skill:Name". */
const evidenceRef = (target: AliasTarget) =>
  target.kind === "item" ? target.itemId : `${target.itemId}/${target.bulletId}`;

const clip = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Compare a saved job with the profile bank (spec §6.3) and store the assessment. The call's target
 * is the job, so a second click while one runs is a `conflict`. An answer that points at anything
 * the model was not shown is refused whole (spec §5).
 */
export async function assessFit(
  db: Db,
  ai: AiClient,
  ownerId: string,
  jobId: string,
): Promise<Result<{ id: string }>> {
  const job = await getJob(db, ownerId, jobId);
  if (!job) return fail("not_found", "That job no longer exists.");
  const bank = await getBank(db, ownerId);
  if (bank.items.length === 0 && bank.skills.length === 0) {
    return fail("validation", "Your profile is empty. Add experience or skills first.");
  }

  const jobBlock = buildJobBlock(job);
  const profile = compactProfile(bank, profileBudget(jobBlock));
  const generated = await ai.generate({
    feature: "fit",
    ownerId,
    targetId: jobId,
    promptVersion: PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    input: buildFitInput(jobBlock, profile.text),
    schema: FitResult,
  });
  if (!generated.ok) return generated;
  const answer = generated.data;

  const unknown = "The AI referred to profile entries that do not exist. Try again.";
  const requirements = [];
  const skillByKey = new Map(profile.skills.map((name) => [name.toLowerCase(), name]));
  for (const r of answer.requirements.slice(0, 40)) {
    // A listed skill is cited by name (spec §5); everything else must be an alias that was shown.
    const named = r.evidence.flatMap((e) => skillByKey.get(e.trim().toLowerCase()) ?? []);
    const evidence = resolveAliases(
      profile.aliases,
      r.evidence.filter((e) => !skillByKey.has(e.trim().toLowerCase())),
    );
    if (!evidence.ok) return fail("schema", unknown);
    requirements.push({
      text: clip(r.text, 300),
      kind: r.kind,
      status: r.status,
      evidence: [
        ...new Set([...evidence.data.map(evidenceRef), ...named.map((n) => `skill:${n}`)]),
      ].slice(0, 6),
      note: r.note ? clip(r.note, 300) || null : null,
    });
  }
  const relevant = resolveAliases(profile.aliases, answer.relevantItems);
  if (!relevant.ok) return fail("schema", unknown);

  const [call] = await db
    .select({ id: aiCalls.id })
    .from(aiCalls)
    .where(
      and(eq(aiCalls.ownerId, ownerId), eq(aiCalls.feature, "fit"), eq(aiCalls.targetId, jobId)),
    )
    .orderBy(desc(aiCalls.createdAt))
    .limit(1);

  const [row] = await db
    .insert(fitAssessments)
    .values({
      ownerId,
      jobId,
      score: Math.min(100, Math.max(0, answer.score)),
      verdict: answer.verdict,
      requirements,
      relevantItemIds: [...new Set(relevant.data.map((t) => t.itemId))],
      summary: clip(answer.summary, 600),
      profileHash: profileHash(bank),
      aiCallId: call?.id ?? null,
    })
    .returning({ id: fitAssessments.id });
  if (!row) throw new Error("fit insert returned no row");
  return ok(row);
}

/** The latest assessment of a job, and whether the bank has changed since. */
export async function getLatestFit(
  db: Db,
  ownerId: string,
  jobId: string,
): Promise<{ fit: FitRow; stale: boolean; bank: Awaited<ReturnType<typeof getBank>> } | null> {
  const [fit] = await db
    .select()
    .from(fitAssessments)
    .where(and(eq(fitAssessments.ownerId, ownerId), eq(fitAssessments.jobId, jobId)))
    .orderBy(desc(fitAssessments.createdAt))
    .limit(1);
  if (!fit) return null;
  const bank = await getBank(db, ownerId);
  return { fit, stale: profileHash(bank) !== fit.profileHash, bank };
}
