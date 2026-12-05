import { and, asc, desc, eq, lt } from "drizzle-orm";
import { AI_PENDING_STALE_MS } from "@/config/ai";
import { getJob } from "@/features/jobs/service";
import { StoredQuestions } from "@/features/prep/questions/schema";
import { isUniqueViolation } from "@/lib/db/errors";
import {
  interviewQuestionSets,
  mockSessions,
  mockTurns,
  type InterviewQuestion,
} from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";

export type SessionRow = typeof mockSessions.$inferSelect;
export type TurnRow = typeof mockTurns.$inferSelect;

export const GONE = "That interview session no longer exists.";
export const OVER = "This session is over. Reload the page.";

export const ownedSession = (ownerId: string, id: string) =>
  and(eq(mockSessions.id, id), eq(mockSessions.ownerId, ownerId));

export interface NextQuestion {
  seq: number;
  question: string;
  isFollowUp: boolean;
  /** Which question of the script this is, from 1. A follow-up keeps its question's number. */
  number: number;
  /** The script question this belongs to. */
  source: InterviewQuestion;
}

/** What to ask after these answered turns, or null when the script is done. */
export function nextQuestion(script: InterviewQuestion[], turns: TurnRow[]): NextQuestion | null {
  const seq = turns.length + 1;
  const asked = turns.filter((t) => !t.isFollowUp).length;
  const last = turns.at(-1);
  const followUp = last && !last.isFollowUp ? last.feedback?.followUp : null;
  const source = script[followUp ? asked - 1 : asked];
  if (!source) return null;
  return {
    seq,
    question: followUp ?? source.text,
    isFollowUp: Boolean(followUp),
    number: followUp ? asked : asked + 1,
    source,
  };
}

/** The session's answered turns, in order. A turn still being read is not one yet. */
export async function answeredTurns(db: Db, ownerId: string, sessionId: string) {
  return db
    .select()
    .from(mockTurns)
    .where(
      and(
        eq(mockTurns.ownerId, ownerId),
        eq(mockTurns.sessionId, sessionId),
        eq(mockTurns.status, "answered"),
      ),
    )
    .orderBy(asc(mockTurns.seq));
}

/** A claim whose request died is dropped, so it cannot block the session. */
export async function dropStaleTurns(db: Db, ownerId: string, sessionId: string) {
  await db
    .delete(mockTurns)
    .where(
      and(
        eq(mockTurns.ownerId, ownerId),
        eq(mockTurns.sessionId, sessionId),
        eq(mockTurns.status, "pending"),
        lt(mockTurns.createdAt, new Date(Date.now() - AI_PENDING_STALE_MS)),
      ),
    );
}

/** The questions a session is fixed to. */
export async function scriptOf(db: Db, ownerId: string, session: SessionRow) {
  const [row] = await db
    .select({ questions: interviewQuestionSets.questions })
    .from(interviewQuestionSets)
    .where(
      and(
        eq(interviewQuestionSets.id, session.questionSetId),
        eq(interviewQuestionSets.ownerId, ownerId),
      ),
    );
  return StoredQuestions.parse(row?.questions);
}

async function newestSetId(db: Db, ownerId: string, jobId: string): Promise<string | null> {
  const rows = await db
    .select({ id: interviewQuestionSets.id, questions: interviewQuestionSets.questions })
    .from(interviewQuestionSets)
    .where(and(eq(interviewQuestionSets.ownerId, ownerId), eq(interviewQuestionSets.jobId, jobId)))
    .orderBy(desc(interviewQuestionSets.createdAt), desc(interviewQuestionSets.id));
  return rows.find((r) => StoredQuestions.safeParse(r.questions).success)?.id ?? null;
}

export interface MockView {
  hasQuestions: boolean;
  /** The active session, or the newest one. */
  session: SessionRow | null;
  script: InterviewQuestion[];
  turns: TurnRow[];
  /** Only for an active session. */
  next: NextQuestion | null;
}

export async function getMock(db: Db, ownerId: string, jobId: string): Promise<MockView> {
  const rows = await db
    .select()
    .from(mockSessions)
    .where(and(eq(mockSessions.ownerId, ownerId), eq(mockSessions.jobId, jobId)))
    .orderBy(desc(mockSessions.createdAt), desc(mockSessions.id));
  const session = rows.find((r) => r.status === "active") ?? rows[0] ?? null;
  const hasQuestions = (await newestSetId(db, ownerId, jobId)) !== null;
  if (!session) return { hasQuestions, session, script: [], turns: [], next: null };
  const script = await scriptOf(db, ownerId, session);
  const turns = await answeredTurns(db, ownerId, session.id);
  const next = session.status === "active" ? nextQuestion(script, turns) : null;
  return { hasQuestions, session, script, turns, next };
}

async function activeSessionId(db: Db, ownerId: string, jobId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: mockSessions.id })
    .from(mockSessions)
    .where(
      and(
        eq(mockSessions.ownerId, ownerId),
        eq(mockSessions.jobId, jobId),
        eq(mockSessions.status, "active"),
      ),
    );
  return row?.id ?? null;
}

/**
 * Start a session on the job's newest questions. With one already active, that one is returned
 * (`existing`) for the person to resume or abandon.
 */
export async function startSession(
  db: Db,
  ownerId: string,
  jobId: string,
): Promise<Result<{ id: string; existing: boolean }>> {
  if (!(await getJob(db, ownerId, jobId))) return fail("not_found", "That job no longer exists.");
  const active = await activeSessionId(db, ownerId, jobId);
  if (active) return ok({ id: active, existing: true });
  const questionSetId = await newestSetId(db, ownerId, jobId);
  if (!questionSetId) return fail("validation", "Write likely questions for this job first.");
  try {
    const [row] = await db
      .insert(mockSessions)
      .values({ ownerId, jobId, questionSetId })
      .returning({ id: mockSessions.id });
    if (!row) throw new Error("mock session insert returned no row");
    return ok({ id: row.id, existing: false });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const winner = await activeSessionId(db, ownerId, jobId);
    return winner
      ? ok({ id: winner, existing: true })
      : fail("conflict", "Reload the page and try again.");
  }
}

export async function abandonSession(
  db: Db,
  ownerId: string,
  id: string,
): Promise<Result<{ id: string }>> {
  const [row] = await db
    .update(mockSessions)
    .set({ status: "abandoned", finishedAt: new Date() })
    .where(and(ownedSession(ownerId, id), eq(mockSessions.status, "active")))
    .returning({ id: mockSessions.id });
  if (row) return ok(row);
  const [found] = await db
    .select({ id: mockSessions.id })
    .from(mockSessions)
    .where(ownedSession(ownerId, id));
  return found ? fail("conflict", OVER) : fail("not_found", GONE);
}
