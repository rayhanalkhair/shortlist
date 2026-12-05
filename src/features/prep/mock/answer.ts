import { and, eq, gt } from "drizzle-orm";
import { AI_PENDING_STALE_MS } from "@/config/ai";
import { getJob } from "@/features/jobs/service";
import { listStories } from "@/features/prep/stories/service";
import type { AiClient } from "@/lib/ai/types";
import { aiCalls, mockSessions, mockTurns, type TurnFeedback } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import {
  buildTurnInput,
  TURN_PROMPT_VERSION,
  TURN_STORIES_MAX,
  TURN_SYSTEM_PROMPT,
} from "./prompt";
import { AnswerInput, MockTurnResult } from "./schema";
import {
  answeredTurns,
  dropStaleTurns,
  GONE,
  nextQuestion,
  ownedSession,
  OVER,
  scriptOf,
  type NextQuestion,
  type TurnRow,
} from "./service";

const BUSY = "This answer is already being read. Wait a moment, then reload.";
const FINISHING = "This interview is being summed up, so it takes no new answer.";
const MOVED_ON = "The interview has moved on. Reload the page.";
const LINE_CHARS = 300;
const POINTS_MAX = 3;

const clip = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, LINE_CHARS);
const score = (value: number) => Math.min(5, Math.max(1, Math.round(value)));
const points = (list: string[]) => list.map(clip).filter(Boolean).slice(0, POINTS_MAX);

export interface Answered {
  turnId: string;
  feedback: TurnFeedback;
  /** The number was already answered with other words, so these were not read. */
  ignored?: boolean;
}

interface Claim {
  turnId: string;
  jobId: string;
  next: NextQuestion;
  previous: TurnRow[];
}

/**
 * Take the turn before the AI is asked: one `pending` row per session and number. A number already
 * answered hands back what was stored.
 */
async function claim(
  db: Db,
  ownerId: string,
  { sessionId, seq, answer }: { sessionId: string; seq: number; answer: string },
): Promise<Result<Claim | { stored: Answered }>> {
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(mockSessions)
      .where(ownedSession(ownerId, sessionId))
      .for("update");
    if (!session) return fail("not_found", GONE);
    await dropStaleTurns(tx, ownerId, sessionId);
    const [taken] = await tx
      .select()
      .from(mockTurns)
      .where(and(eq(mockTurns.sessionId, sessionId), eq(mockTurns.seq, seq)));
    if (taken) {
      return taken.status === "answered" && taken.feedback
        ? ok({
            stored: {
              turnId: taken.id,
              feedback: taken.feedback,
              ...(taken.answer !== answer && { ignored: true }),
            },
          })
        : fail("conflict", BUSY);
    }
    if (session.status !== "active") return fail("conflict", OVER);
    const [summing] = await tx
      .select({ id: aiCalls.id })
      .from(aiCalls)
      .where(
        and(
          eq(aiCalls.ownerId, ownerId),
          eq(aiCalls.feature, "mock_summary"),
          eq(aiCalls.targetId, sessionId),
          eq(aiCalls.status, "pending"),
          gt(aiCalls.createdAt, new Date(Date.now() - AI_PENDING_STALE_MS)),
        ),
      );
    if (summing) return fail("conflict", FINISHING);
    const previous = await answeredTurns(tx, ownerId, sessionId);
    const next = nextQuestion(await scriptOf(tx, ownerId, session), previous);
    if (next?.seq !== seq) return fail("conflict", MOVED_ON);
    const [row] = await tx
      .insert(mockTurns)
      .values({
        ownerId,
        sessionId,
        seq,
        question: next.question,
        isFollowUp: next.isFollowUp,
        answer,
      })
      .returning({ id: mockTurns.id });
    if (!row) throw new Error("mock turn insert returned no row");
    return ok({ turnId: row.id, jobId: session.jobId, next, previous });
  });
}

/**
 * Answer the current question and get feedback (S13). Nothing is kept when the call fails, and an
 * answer to a session that ended meanwhile is dropped.
 */
export async function submitAnswer(
  db: Db,
  ai: AiClient,
  ownerId: string,
  input: AnswerInput,
): Promise<Result<Answered>> {
  const parsed = AnswerInput.safeParse(input);
  if (!parsed.success) {
    return fail("validation", parsed.error.issues[0]?.message ?? "Invalid input.");
  }
  const { sessionId, answer } = parsed.data;
  const claimed = await claim(db, ownerId, parsed.data);
  if (!claimed.ok) return claimed;
  if ("stored" in claimed.data) return ok(claimed.data.stored);
  const { turnId, jobId, next, previous } = claimed.data;
  const pending = and(eq(mockTurns.id, turnId), eq(mockTurns.status, "pending"));

  let saved = false;
  try {
    const job = await getJob(db, ownerId, jobId);
    if (!job) return fail("not_found", "That job no longer exists.");
    // The question's linked stories that are still approved.
    const stories = (await listStories(db, ownerId))
      .filter((s) => s.approved && next.source.storyIds.includes(s.row.id))
      .slice(0, TURN_STORIES_MAX);

    const generated = await ai.generate({
      feature: "mock_turn",
      ownerId,
      targetId: turnId,
      promptVersion: TURN_PROMPT_VERSION,
      system: TURN_SYSTEM_PROMPT,
      input: buildTurnInput({
        job,
        previous: previous.map((t) => ({ question: t.question, answer: t.answer ?? "" })),
        titles: stories.map((s) => s.row.title),
        question: next.question,
        answer,
      }),
      schema: MockTurnResult,
    });
    if (!generated.ok) return generated;
    const { feedback: read, followUp } = generated.data;

    let suggestedStoryId: string | null = null;
    if (read.suggestedStory !== null) {
      const match = /^s([1-9]\d*)$/.exec(read.suggestedStory.trim());
      const story = match ? stories[Number(match[1]) - 1] : undefined;
      if (!story) return fail("schema", "The AI referred to things it was not shown. Try again.");
      suggestedStoryId = story.row.id;
    }
    const feedback: TurnFeedback = {
      structure: score(read.structure),
      specificity: score(read.specificity),
      length: read.length,
      strengths: points(read.strengths),
      fixes: points(read.fixes),
      suggestedStoryId,
      rewriteHint: clip(read.rewriteHint),
      followUp: next.isFollowUp ? null : clip(followUp ?? "") || null,
    };

    const written = await db.transaction(async (tx) => {
      const [session] = await tx
        .select({ status: mockSessions.status })
        .from(mockSessions)
        .where(ownedSession(ownerId, sessionId))
        .for("update");
      if (session?.status !== "active") return fail("conflict", OVER);
      const [row] = await tx
        .update(mockTurns)
        .set({ status: "answered", feedback })
        .where(pending)
        .returning({ id: mockTurns.id });
      return row ? ok(row) : fail("conflict", "That took too long and was discarded. Try again.");
    });
    if (!written.ok) return written;
    saved = true;
    return ok({ turnId, feedback });
  } finally {
    if (!saved) await db.delete(mockTurns).where(pending);
  }
}
