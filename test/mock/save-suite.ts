import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveAnswerStory } from "../../src/features/prep/mock/save.ts";
import { startSession } from "../../src/features/prep/mock/service.ts";
import { generateQuestions } from "../../src/features/prep/questions/service.ts";
import {
  approveStory,
  createStory,
  getStory,
  listStories,
  saveStory,
} from "../../src/features/prep/stories/service.ts";
import { mockSessions, mockTurns } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";
import { feedback } from "./suite.ts";

const ANSWER = "I cut the build time by 35% for Globex.";

/** An answer saved as a STAR draft (task 7.6). Shared by PGlite and real Postgres. */
export function defineSaveSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`mock answer to STAR draft (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "save");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const answered = async () => {
      const s = await world.scene();
      must(
        await generateQuestions(handle.db, world.fake(), s.ownerId, {
          jobId: s.jobId,
          key: world.key(),
        }),
      );
      const { id } = must(await startSession(handle.db, s.ownerId, s.jobId));
      const [turn] = await handle.db
        .insert(mockTurns)
        .values({
          ownerId: s.ownerId,
          sessionId: id,
          seq: 1,
          question: "Tell me about a hard problem.",
          isFollowUp: false,
          status: "answered",
          answer: ANSWER,
          feedback: feedback(),
        })
        .returning({ id: mockTurns.id });
      if (!turn) throw new Error("no turn");
      return { ...s, sessionId: id, turnId: turn.id };
    };
    const story = (action: string, itemIds: string[] = []) => ({
      title: "A faster build",
      situation: "",
      task: "",
      action,
      result: "",
      tags: [],
      itemIds,
    });

    it("saves a draft backed by the answer and the chosen entries", async () => {
      const s = await answered();
      const { id } = must(
        await saveAnswerStory(
          handle.db,
          s.ownerId,
          s.turnId,
          story(`${ANSWER} It was a design system in React.`, [s.itemId]),
        ),
      );
      const saved = await getStory(handle.db, s.ownerId, id);
      expect(saved?.row.status).toBe("draft");
      expect(saved?.errors).toEqual([]);
      expect(saved?.warnings).toEqual([]);
    });

    it("refuses a number that is in neither the answer nor the entries", async () => {
      const s = await answered();
      const result = await saveAnswerStory(
        handle.db,
        s.ownerId,
        s.turnId,
        story("I cut the build time by 80%."),
      );
      expect(code(result)).toBe("validation");
      expect(result.ok ? "" : result.error.message).toContain("80%");
      expect(await listStories(handle.db, s.ownerId)).toHaveLength(0);
    });

    it("keeps verifying after an edit and an approval, even with the session gone", async () => {
      const s = await answered();
      const { id } = must(await saveAnswerStory(handle.db, s.ownerId, s.turnId, story(ANSWER)));
      const first = await getStory(handle.db, s.ownerId, id);
      must(
        await saveStory(
          handle.db,
          s.ownerId,
          id,
          story("For Globex I cut the build time by 35%."),
          first?.revision ?? "",
        ),
      );
      const edited = await getStory(handle.db, s.ownerId, id);
      must(
        await approveStory(
          handle.db,
          s.ownerId,
          id,
          edited?.warnings ?? [],
          edited?.revision ?? "",
        ),
      );
      await handle.db.delete(mockSessions).where(eq(mockSessions.id, s.sessionId));
      const [listed] = await listStories(handle.db, s.ownerId);
      expect(listed).toMatchObject({ errors: [], approved: true, fromAnswer: true });
    });

    it("gives a story written by hand no such source", async () => {
      const s = await answered();
      expect(code(await createStory(handle.db, s.ownerId, story(ANSWER)))).toBe("validation");
    });

    it("refuses another owner's turn and one that is not answered", async () => {
      const s = await answered();
      const other = await world.scene();
      expect(code(await saveAnswerStory(handle.db, other.ownerId, s.turnId, story("x")))).toBe(
        "not_found",
      );
      await handle.db
        .update(mockTurns)
        .set({ status: "pending" })
        .where(eq(mockTurns.id, s.turnId));
      expect(code(await saveAnswerStory(handle.db, s.ownerId, s.turnId, story("x")))).toBe(
        "not_found",
      );
    });
  });
}
