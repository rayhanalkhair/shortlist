import { and, asc, eq } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/db/errors";
import { answerBank } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { ANSWERS_MAX, type AnswerEdit, type AnswerInput } from "./schema";

export type AnswerRow = typeof answerBank.$inferSelect;

const GONE = "That answer no longer exists.";

const owned = (ownerId: string, id: string) =>
  and(eq(answerBank.id, id), eq(answerBank.ownerId, ownerId));

export async function listAnswers(db: Db, ownerId: string): Promise<AnswerRow[]> {
  return db
    .select()
    .from(answerBank)
    .where(eq(answerBank.ownerId, ownerId))
    .orderBy(asc(answerBank.sortOrder), asc(answerBank.updatedAt), asc(answerBank.id));
}

/** New answers go last. One answer per fixed kind; custom ones are unlimited up to the cap. */
export async function addAnswer(
  db: Db,
  ownerId: string,
  input: AnswerInput,
): Promise<Result<{ id: string }>> {
  const rows = await listAnswers(db, ownerId);
  if (rows.length >= ANSWERS_MAX) {
    return fail("validation", `You can keep ${String(ANSWERS_MAX)} answers. Delete one first.`);
  }
  try {
    const [row] = await db
      .insert(answerBank)
      .values({
        ownerId,
        key: input.key,
        label: input.label.trim(),
        text: input.text.trim(),
        sortOrder: (rows.at(-1)?.sortOrder ?? -1) + 1,
      })
      .returning({ id: answerBank.id });
    if (!row) throw new Error("answer insert returned no row");
    return ok(row);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return fail("conflict", "You already have an answer of that kind. Edit that one.");
  }
}

export async function updateAnswer(
  db: Db,
  ownerId: string,
  id: string,
  edit: AnswerEdit,
): Promise<Result<{ id: string }>> {
  const [row] = await db
    .update(answerBank)
    .set({ label: edit.label.trim(), text: edit.text.trim(), updatedAt: new Date() })
    .where(owned(ownerId, id))
    .returning({ id: answerBank.id });
  return row ? ok(row) : fail("not_found", GONE);
}

export async function removeAnswer(
  db: Db,
  ownerId: string,
  id: string,
): Promise<Result<{ id: string }>> {
  const [row] = await db
    .delete(answerBank)
    .where(owned(ownerId, id))
    .returning({ id: answerBank.id });
  return row ? ok(row) : fail("not_found", GONE);
}

/** Move one place up or down. The whole list is renumbered, so gaps and ties cannot stay. */
export async function moveAnswer(
  db: Db,
  ownerId: string,
  id: string,
  direction: "up" | "down",
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    const rows = await listAnswers(tx, ownerId);
    const from = rows.findIndex((r) => r.id === id);
    if (from < 0) return fail("not_found", GONE);
    const to = from + (direction === "up" ? -1 : 1);
    const [moved] = rows.splice(from, 1);
    if (!moved) return fail("not_found", GONE);
    rows.splice(Math.max(0, Math.min(rows.length, to)), 0, moved);
    for (const [sortOrder, row] of rows.entries()) {
      if (row.sortOrder === sortOrder) continue;
      await tx.update(answerBank).set({ sortOrder }).where(owned(ownerId, row.id));
    }
    return ok({ id });
  });
}
