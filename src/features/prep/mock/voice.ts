import { eq } from "drizzle-orm";
import { mockSessions } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { isUuid } from "@/lib/uuid";
import { answeredTurns, GONE, nextQuestion, ownedSession, OVER, scriptOf } from "./service";

/** An active session of this owner. Another owner's session, or none, looks the same (404). */
export async function voiceSession(
  db: Db,
  ownerId: string,
  sessionId: string,
): Promise<Result<{ id: string }>> {
  if (!isUuid(sessionId)) return fail("not_found", GONE);
  const [row] = await db
    .select({ id: mockSessions.id, status: mockSessions.status })
    .from(mockSessions)
    .where(ownedSession(ownerId, sessionId));
  if (!row) return fail("not_found", GONE);
  if (row.status !== "active") return fail("conflict", OVER);
  return ok({ id: row.id });
}

/**
 * The words of one question, from the database. The next question has no turn row yet (a turn is
 * created when it is answered), so a question is named by its number in the session, never by
 * text. An asked question may be heard again; a number the session has not reached is refused.
 */
export async function questionToSpeak(
  db: Db,
  ownerId: string,
  sessionId: string,
  seq: number,
): Promise<Result<{ text: string }>> {
  const session = await voiceSession(db, ownerId, sessionId);
  if (!session.ok) return session;
  const [row] = await db.select().from(mockSessions).where(eq(mockSessions.id, session.data.id));
  if (!row) return fail("not_found", GONE);
  const turns = await answeredTurns(db, ownerId, row.id);
  const asked = turns.find((t) => t.seq === seq);
  if (asked) return ok({ text: asked.question });
  const next = nextQuestion(await scriptOf(db, ownerId, row), turns);
  if (next?.seq === seq) return ok({ text: next.question });
  return fail("not_found", "That question is not part of this interview yet.");
}
