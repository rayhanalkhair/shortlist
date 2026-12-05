import { and, desc, eq } from "drizzle-orm";
import { AI_FEATURES, GROQ_LIMITS } from "@/config/ai";
import { getJob } from "@/features/jobs/service";
import { resumeOutline, type OutlineItem } from "@/features/resumes/outline";
import { buildJobBlock } from "@/features/resumes/prompt";
import { getVersion } from "@/features/resumes/service";
import { CHARS_PER_TOKEN } from "@/lib/ai/estimate";
import { toGroqSchema } from "@/lib/ai/json-schema";
import type { AiClient } from "@/lib/ai/types";
import { reviews, type ReviewItem } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { buildCriticInput, PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";
import { CriticResult, SEVERITIES } from "./schema";

export type ReviewRow = typeof reviews.$inferSelect;

const MAX_ITEMS = 12;
const clip = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);

/** Characters left for the resume once everything else in the request is counted. */
function resumeBudget(jobBlock: string): number {
  const room = GROQ_LIMITS.maxRequestTokens - AI_FEATURES.critic.maxOutputTokens - 100;
  const fixed =
    SYSTEM_PROMPT.length +
    JSON.stringify(toGroqSchema(CriticResult)).length +
    buildCriticInput(jobBlock, "").length;
  return Math.max(0, Math.floor(room * CHARS_PER_TOKEN) - fixed);
}

/** "i2.b1" → "Frontend Engineer, bullet 1". An id the model was not shown points nowhere. */
function targetLabel(ref: string | null, items: OutlineItem[]): string | null {
  const match = /^(i\d+)(?:\.b([1-9]\d*))?$/.exec(ref?.trim() ?? "");
  const entry = items.find((e) => e.alias === match?.[1]);
  if (!entry) return null;
  const bullet = match?.[2] ? Number(match[2]) : null;
  if (bullet === null) return entry.item.title;
  return bullet <= entry.bullets.length ? `${entry.item.title}, bullet ${String(bullet)}` : null;
}

/**
 * Ask the critic about a frozen version (S9) and keep its answer. The version is the call's target,
 * so a second click while one runs is a `conflict`. A failure writes nothing.
 */
export async function reviewResume(
  db: Db,
  ai: AiClient,
  ownerId: string,
  versionId: string,
): Promise<Result<{ id: string }>> {
  const version = await getVersion(db, ownerId, versionId);
  if (!version) return fail("not_found", "That resume no longer exists.");
  if (version.row.status !== "frozen" || !version.doc) {
    return fail("conflict", "Freeze this version before asking for a review.");
  }
  const job = version.row.jobId ? await getJob(db, ownerId, version.row.jobId) : null;
  const jobBlock = job ? buildJobBlock(job, []) : "Job: not given";
  const outline = resumeOutline(version.doc, resumeBudget(jobBlock));

  let aiCallId: string | null = null;
  const generated = await ai.generate({
    feature: "critic",
    ownerId,
    targetId: versionId,
    promptVersion: PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    input: buildCriticInput(jobBlock, outline.text),
    schema: CriticResult,
    onCall: (id) => (aiCallId = id),
  });
  if (!generated.ok) return generated;
  const answer = generated.data;

  const items: ReviewItem[] = answer.items
    .map((item) => ({
      section: clip(item.section, 60),
      target: targetLabel(item.targetRef, outline.items),
      severity: item.severity,
      issue: clip(item.issue, 400),
      suggestion: clip(item.suggestion, 400),
    }))
    .filter((item) => item.issue !== "")
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
    .slice(0, MAX_ITEMS);

  const [row] = await db
    .insert(reviews)
    .values({
      ownerId,
      resumeVersionId: versionId,
      type: "ai",
      score: Math.min(100, Math.max(0, answer.score)),
      summary: clip(answer.summary, 600),
      items,
      aiCallId,
    })
    .returning({ id: reviews.id });
  if (!row) throw new Error("review insert returned no row");
  return ok(row);
}

/** The newest AI review of a version. */
export async function getLatestReview(
  db: Db,
  ownerId: string,
  versionId: string,
): Promise<ReviewRow | null> {
  const [row] = await db
    .select()
    .from(reviews)
    .where(
      and(
        eq(reviews.ownerId, ownerId),
        eq(reviews.resumeVersionId, versionId),
        eq(reviews.type, "ai"),
      ),
    )
    .orderBy(desc(reviews.createdAt))
    .limit(1);
  return row ?? null;
}
