import { and, desc, eq, lt, sql } from "drizzle-orm";
import { AI_PENDING_STALE_MS } from "@/config/ai";
import { getLatestFit } from "@/features/fit/service";
import { getJob } from "@/features/jobs/service";
import { listStories } from "@/features/prep/stories/service";
import type { AiClient } from "@/lib/ai/types";
import { isUniqueViolation } from "@/lib/db/errors";
import { interviewQuestionSets, type InterviewQuestion } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import {
  buildQuestionsInput,
  GAPS_MAX,
  PROMPT_VERSION,
  STORIES_MAX,
  SYSTEM_PROMPT,
  type Gap,
} from "./prompt";
import { QUESTIONS_MAX, QUESTIONS_MIN, QuestionsResult, StoredQuestions } from "./schema";

/** The idempotency key is claimed with this placeholder before the AI runs, as for resumes. */
const PENDING = { pending: true } as unknown as InterviewQuestion[];
const isPending = sql`${interviewQuestionSets.questions} ->> 'pending' = 'true'`;

const BUSY = "Questions for this job are already being written. Wait a moment, then reload.";
const UNKNOWN = "The AI referred to things it was not shown. Try again.";
const TEXT_CHARS = 300;

const clip = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, TEXT_CHARS);

export interface QuestionSet {
  questions: InterviewQuestion[];
  createdAt: Date;
}

/** A job's newest finished set, and whether another is being written now. */
export async function getQuestions(
  db: Db,
  ownerId: string,
  jobId: string,
): Promise<{ set: QuestionSet | null; writing: boolean }> {
  const rows = await db
    .select()
    .from(interviewQuestionSets)
    .where(and(eq(interviewQuestionSets.ownerId, ownerId), eq(interviewQuestionSets.jobId, jobId)))
    .orderBy(desc(interviewQuestionSets.createdAt), desc(interviewQuestionSets.id));
  const cutoff = Date.now() - AI_PENDING_STALE_MS;
  let set: QuestionSet | null = null;
  let writing = false;
  for (const row of rows) {
    const parsed = StoredQuestions.safeParse(row.questions);
    if (parsed.success) {
      set = { questions: parsed.data, createdAt: row.createdAt };
      break;
    }
    if (row.createdAt.getTime() > cutoff) writing = true;
  }
  return { set, writing };
}

async function findByKey(db: Db, ownerId: string, key: string) {
  const [row] = await db
    .select({ id: interviewQuestionSets.id, jobId: interviewQuestionSets.jobId })
    .from(interviewQuestionSets)
    .where(
      and(
        eq(interviewQuestionSets.ownerId, ownerId),
        eq(interviewQuestionSets.idempotencyKey, key),
      ),
    );
  return row ?? null;
}

/** What the fit check found partial or missing, must-haves first. */
async function fitGaps(db: Db, ownerId: string, jobId: string): Promise<Gap[]> {
  const latest = await getLatestFit(db, ownerId, jobId);
  const gaps = (latest?.fit.requirements ?? []).flatMap((r) =>
    r.status === "met" ? [] : [{ kind: r.kind, status: r.status, text: r.text }],
  );
  return gaps
    .sort((a, b) => Number(a.kind === "nice") - Number(b.kind === "nice"))
    .slice(0, GAPS_MAX);
}

/**
 * The model's answer as stored. Anything pointing at what it was not shown refuses the whole answer.
 * A gap it left out gets a plain question written here, and gap questions survive the cap.
 */
function buildQuestions(
  answer: QuestionsResult,
  gaps: Gap[],
  storyIds: string[],
): Result<InterviewQuestion[]> {
  const pick = <T>(list: T[], prefix: string, alias: string): T | undefined => {
    const match = new RegExp(`^${prefix}([1-9]\\d*)$`).exec(alias.trim());
    return match ? list[Number(match[1]) - 1] : undefined;
  };
  const seen = new Set<string>();
  const covered = new Set<Gap>();
  const questions: InterviewQuestion[] = [];
  for (const q of answer.questions) {
    const ids = q.stories.map((alias) => pick(storyIds, "s", alias));
    const gap = q.gap === null ? null : pick(gaps, "g", q.gap);
    if (gap === undefined || ids.includes(undefined)) return fail("schema", UNKNOWN);
    const text = clip(q.text);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    if (gap) covered.add(gap);
    questions.push({
      text,
      kind: q.kind,
      why: clip(q.why),
      storyIds: [...new Set(ids as string[])],
      gap: gap?.text ?? null,
    });
  }
  for (const gap of gaps) {
    if (covered.has(gap)) continue;
    questions.push({
      text: clip(`The post asks for "${gap.text}". How would you cover it?`),
      kind: "role",
      why: "Your fit check marked this as a gap.",
      storyIds: [],
      gap: gap.text,
    });
  }
  if (questions.length < QUESTIONS_MIN) {
    return fail("schema", "The AI wrote too few questions. Try again.");
  }
  const gapFirst = [...questions.filter((q) => q.gap), ...questions.filter((q) => !q.gap)];
  const kept = new Set(gapFirst.slice(0, QUESTIONS_MAX));
  return ok(questions.filter((q) => kept.has(q)));
}

export interface Generated {
  id: string;
  /** True when this key had already been used and no AI call was made. */
  existing: boolean;
}

/**
 * Write likely questions for a job (S12). The key is claimed before the AI call, so a repeat returns
 * the same set. Nothing is saved when the call fails, and an earlier set stays.
 */
export async function generateQuestions(
  db: Db,
  ai: AiClient,
  ownerId: string,
  { jobId, key }: { jobId: string; key: string },
): Promise<Result<Generated>> {
  const job = await getJob(db, ownerId, jobId);
  if (!job) return fail("not_found", "That job no longer exists.");
  const repeat = (found: { id: string; jobId: string }): Result<Generated> =>
    found.jobId === jobId
      ? ok({ id: found.id, existing: true })
      : fail("conflict", "Reload the page and try again.");

  const owned = (id: string) =>
    and(eq(interviewQuestionSets.id, id), eq(interviewQuestionSets.ownerId, ownerId));
  await db
    .delete(interviewQuestionSets)
    .where(
      and(
        eq(interviewQuestionSets.ownerId, ownerId),
        isPending,
        lt(interviewQuestionSets.createdAt, new Date(Date.now() - AI_PENDING_STALE_MS)),
      ),
    );

  const before = await findByKey(db, ownerId, key);
  if (before) return repeat(before);

  let claim: string;
  try {
    const [row] = await db
      .insert(interviewQuestionSets)
      .values({ ownerId, jobId, questions: PENDING, idempotencyKey: key })
      .returning({ id: interviewQuestionSets.id });
    if (!row) throw new Error("question set insert returned no row");
    claim = row.id;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const winner = await findByKey(db, ownerId, key);
    return winner ? repeat(winner) : fail("conflict", BUSY);
  }

  let saved = false;
  try {
    const gaps = await fitGaps(db, ownerId, jobId);
    // A story the bank no longer backs is not offered.
    const stories = (await listStories(db, ownerId))
      .filter((s) => s.row.status === "approved" && s.errors.length === 0)
      .slice(0, STORIES_MAX);

    let aiCallId: string | null = null;
    const generated = await ai.generate({
      feature: "questions",
      ownerId,
      targetId: jobId,
      promptVersion: PROMPT_VERSION,
      system: SYSTEM_PROMPT,
      input: buildQuestionsInput(
        job,
        gaps,
        stories.map((s) => s.row.title),
      ),
      schema: QuestionsResult,
      onCall: (id) => (aiCallId = id),
    });
    if (!generated.ok) return generated;
    const questions = buildQuestions(
      generated.data,
      gaps,
      stories.map((s) => s.row.id),
    );
    if (!questions.ok) return questions;

    const [row] = await db
      .update(interviewQuestionSets)
      // The set is as new as its content, not as its claim.
      .set({ questions: questions.data, aiCallId, createdAt: new Date() })
      .where(and(owned(claim), isPending))
      .returning({ id: interviewQuestionSets.id });
    if (!row) return fail("conflict", "That took too long and was discarded. Try again.");
    saved = true;
    return ok({ id: row.id, existing: false });
  } finally {
    if (!saved) await db.delete(interviewQuestionSets).where(and(owned(claim), isPending));
  }
}
