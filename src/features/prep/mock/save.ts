import { and, eq } from "drizzle-orm";
import type { StoryInput } from "@/features/prep/stories/schema";
import { createStory } from "@/features/prep/stories/service";
import { mockTurns } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, type Result } from "@/lib/result";

/**
 * Save one of the person's own answers as a STAR draft (S13). The stored answer and the chosen
 * entries back it (spec §12).
 */
export async function saveAnswerStory(
  db: Db,
  ownerId: string,
  turnId: string,
  story: StoryInput,
): Promise<Result<{ id: string }>> {
  const [turn] = await db
    .select({ answer: mockTurns.answer })
    .from(mockTurns)
    .where(
      and(
        eq(mockTurns.id, turnId),
        eq(mockTurns.ownerId, ownerId),
        eq(mockTurns.status, "answered"),
      ),
    );
  if (!turn?.answer) return fail("not_found", "That answer no longer exists.");
  return createStory(db, ownerId, story, turn.answer);
}
