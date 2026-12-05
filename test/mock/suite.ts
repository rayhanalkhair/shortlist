import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abandonSession, getMock, startSession } from "../../src/features/prep/mock/service.ts";
import { generateQuestions } from "../../src/features/prep/questions/service.ts";
import {
  interviewQuestionSets,
  mockSessions,
  mockTurns,
  type TurnFeedback,
} from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

export const feedback = (followUp: string | null = null): TurnFeedback => ({
  structure: 3,
  specificity: 4,
  length: "ok",
  strengths: ["Clear."],
  fixes: ["Name the result."],
  suggestedStoryId: null,
  rewriteHint: "Lead with the result.",
  followUp,
});

/** The session flow (task 7.2). Shared by PGlite and real Postgres. */
export function defineMockSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`mock interview sessions (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "mock");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const scripted = async () => {
      const s = await world.scene();
      must(
        await generateQuestions(handle.db, world.fake(), s.ownerId, {
          jobId: s.jobId,
          key: world.key(),
        }),
      );
      await world.rest();
      return s;
    };
    const view = (s: { ownerId: string; jobId: string }) => getMock(handle.db, s.ownerId, s.jobId);
    const answered = (
      ownerId: string,
      sessionId: string,
      seq: number,
      isFollowUp = false,
      followUp: string | null = null,
    ) =>
      handle.db.insert(mockTurns).values({
        ownerId,
        sessionId,
        seq,
        question: `q${String(seq)}`,
        isFollowUp,
        status: "answered",
        answer: "An answer.",
        feedback: feedback(followUp),
      });

    it("needs a finished question set", async () => {
      const s = await world.scene();
      expect((await view(s)).hasQuestions).toBe(false);
      expect(code(await startSession(handle.db, s.ownerId, s.jobId))).toBe("validation");
    });

    it("starts once, and offers the active session on a second start", async () => {
      const s = await scripted();
      const first = must(await startSession(handle.db, s.ownerId, s.jobId));
      expect(first.existing).toBe(false);
      const again = must(await startSession(handle.db, s.ownerId, s.jobId));
      expect(again).toEqual({ id: first.id, existing: true });
      const both = await Promise.all([
        startSession(handle.db, s.ownerId, s.jobId),
        startSession(handle.db, s.ownerId, s.jobId),
      ]);
      expect(both.map((r) => must(r).id)).toEqual([first.id, first.id]);
    });

    it("asks the set's questions in order, with at most one follow-up each", async () => {
      const s = await scripted();
      const { id } = must(await startSession(handle.db, s.ownerId, s.jobId));
      const script = (await view(s)).script;
      expect(script.length).toBeGreaterThanOrEqual(10);
      expect((await view(s)).next).toMatchObject({
        seq: 1,
        number: 1,
        isFollowUp: false,
        question: script[0]?.text,
      });
      await answered(s.ownerId, id, 1, false, "Tell me more?");
      expect((await view(s)).next).toMatchObject({
        seq: 2,
        number: 1,
        isFollowUp: true,
        question: "Tell me more?",
      });
      // A follow-up never earns another, whatever was stored with it.
      await answered(s.ownerId, id, 2, true, "And more?");
      expect((await view(s)).next).toMatchObject({
        seq: 3,
        number: 2,
        isFollowUp: false,
        question: script[1]?.text,
      });
    });

    it("has no next question after the last one", async () => {
      const s = await scripted();
      const { id } = must(await startSession(handle.db, s.ownerId, s.jobId));
      const total = (await view(s)).script.length;
      for (let seq = 1; seq <= total; seq += 1) await answered(s.ownerId, id, seq);
      expect((await view(s)).next).toBeNull();
    });

    it("keeps its script when the questions are written again", async () => {
      const s = await scripted();
      must(await startSession(handle.db, s.ownerId, s.jobId));
      const before = (await view(s)).script.map((q) => q.text);
      await handle.db.insert(interviewQuestionSets).values({
        ownerId: s.ownerId,
        jobId: s.jobId,
        questions: before.map((_, i) => ({
          text: `New ${String(i)}?`,
          kind: "role" as const,
          why: "w",
          storyIds: [],
          gap: null,
        })),
        idempotencyKey: world.key(),
        createdAt: new Date(Date.now() + 60_000),
      });
      expect((await view(s)).script.map((q) => q.text)).toEqual(before);
      expect((await view(s)).next?.question).toBe(before[0]);
    });

    it("abandons a session, and a new one takes the newest set", async () => {
      const s = await scripted();
      const { id } = must(await startSession(handle.db, s.ownerId, s.jobId));
      await answered(s.ownerId, id, 1);
      must(await abandonSession(handle.db, s.ownerId, id));
      const after = await view(s);
      expect(after.session?.status).toBe("abandoned");
      expect(after.next).toBeNull();
      expect(code(await abandonSession(handle.db, s.ownerId, id))).toBe("conflict");
      const next = must(await startSession(handle.db, s.ownerId, s.jobId));
      expect(next.existing).toBe(false);
      expect((await view(s)).session?.id).toBe(next.id);
    });

    it("hides another owner's job and session", async () => {
      const s = await scripted();
      const other = await world.scene();
      const { id } = must(await startSession(handle.db, s.ownerId, s.jobId));
      expect(code(await startSession(handle.db, other.ownerId, s.jobId))).toBe("not_found");
      expect(code(await abandonSession(handle.db, other.ownerId, id))).toBe("not_found");
      expect((await getMock(handle.db, other.ownerId, s.jobId)).session).toBeNull();
      const rows = await handle.db
        .select()
        .from(mockSessions)
        .where(and(eq(mockSessions.id, id), eq(mockSessions.status, "active")));
      expect(rows).toHaveLength(1);
    });
  });
}
