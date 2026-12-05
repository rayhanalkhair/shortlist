import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AI_PENDING_STALE_MS, GROQ_LIMITS } from "../../src/config/ai.ts";
import { submitAnswer } from "../../src/features/prep/mock/answer.ts";
import { ANSWER_MAX_CHARS } from "../../src/features/prep/mock/schema.ts";
import { abandonSession, getMock, startSession } from "../../src/features/prep/mock/service.ts";
import { generateQuestions } from "../../src/features/prep/questions/service.ts";
import { approveStory, createStory, getStory } from "../../src/features/prep/stories/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { buildClient } from "../../src/lib/ai/client.ts";
import { aiCalls, jobs, mockTurns } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";
import { feedback } from "./suite.ts";

const reply = (extra: Record<string, unknown> = {}) => ({
  feedback: {
    structure: 3,
    specificity: 4,
    length: "ok",
    strengths: ["Clear."],
    fixes: ["Name the result."],
    suggestedStory: null,
    rewriteHint: "Lead with the result.",
    ...extra,
  },
  followUp: "What happened next?",
});

/** Answering one question (task 7.3). Shared by PGlite and real Postgres. */
export function defineAnswerSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`mock interview answers (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "answers");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const started = async (prepare?: (s: Awaited<ReturnType<World["scene"]>>) => Promise<void>) => {
      const s = await world.scene();
      await prepare?.(s);
      must(
        await generateQuestions(handle.db, world.fake(), s.ownerId, {
          jobId: s.jobId,
          key: world.key(),
        }),
      );
      const { id } = must(await startSession(handle.db, s.ownerId, s.jobId));
      await world.rest();
      return { ...s, sessionId: id };
    };
    type Started = Awaited<ReturnType<typeof started>>;
    const submit = (s: Started, seq: number, client = world.fake(), answer = "I built it.") =>
      submitAnswer(handle.db, client, s.ownerId, { sessionId: s.sessionId, seq, answer });
    const calls = (ownerId: string) =>
      handle.db
        .select()
        .from(aiCalls)
        .where(and(eq(aiCalls.ownerId, ownerId), eq(aiCalls.feature, "mock_turn")));
    const rows = (sessionId: string) =>
      handle.db.select().from(mockTurns).where(eq(mockTurns.sessionId, sessionId));

    it("stores the answer and feedback, then asks the follow-up", async () => {
      const s = await started();
      const { client, seen } = world.scripted(reply({ structure: 9, specificity: -1 }));
      const result = must(await submit(s, 1, client));
      expect(result.feedback).toMatchObject({
        structure: 5,
        specificity: 1,
        followUp: "What happened next?",
      });
      const view = await getMock(handle.db, s.ownerId, s.jobId);
      expect(view.turns[0]).toMatchObject({ answer: "I built it.", status: "answered" });
      expect(view.next).toMatchObject({ seq: 2, isFollowUp: true });
      expect(seen[0]?.input).toContain(view.script[0]?.text);
      expect(seen[0]?.input).toContain("I built it.");
      expect(seen[0]?.input).not.toContain("ana.private@example.test");

      await world.rest();
      expect(must(await submit(s, 2, client)).feedback.followUp).toBeNull();
    });

    it("makes one call for two submits at once, and returns the stored feedback after", async () => {
      const s = await started();
      const { client, seen } = world.scripted(reply());
      const both = await Promise.all([submit(s, 1, client), submit(s, 1, client)]);
      expect(both.some((r) => r.ok)).toBe(true);
      expect(seen).toHaveLength(1);
      const again = must(await submit(s, 1, client, "A different answer."));
      expect(again.ignored).toBe(true);
      expect(must(await submit(s, 1, client)).ignored).toBeUndefined();
      expect(again.feedback).toEqual(both.flatMap((r) => (r.ok ? [r.data.feedback] : []))[0]);
      expect(seen).toHaveLength(1);
      expect(await rows(s.sessionId)).toHaveLength(1);
      expect((await rows(s.sessionId))[0]?.answer).toBe("I built it.");
    });

    it("refuses an empty or too long answer and a question that is not next", async () => {
      const s = await started();
      expect(code(await submit(s, 1, world.fake(), "  "))).toBe("validation");
      expect(code(await submit(s, 1, world.fake(), "a".repeat(3001)))).toBe("validation");
      expect(code(await submit(s, 3))).toBe("conflict");
      expect(await calls(s.ownerId)).toHaveLength(0);
      expect(await rows(s.sessionId)).toHaveLength(0);
      must(await submit(s, 1, world.fake(), "a".repeat(3000)));
    });

    it("keeps nothing when the call fails or names a story it was not shown", async () => {
      const s = await started();
      for (const bad of [{ nonsense: true }, reply({ suggestedStory: "s9" })]) {
        const { client } = world.scripted(bad);
        expect(code(await submit(s, 1, client))).toBe("schema");
        await world.rest();
      }
      expect(await rows(s.sessionId)).toHaveLength(0);
      must(await submit(s, 1));
    });

    it("suggests a story by id from the ones linked to the question", async () => {
      let storyId = "";
      const s = await started(async (scene) => {
        const created = must(
          await createStory(handle.db, scene.ownerId, {
            title: "Design system",
            situation: "",
            task: "",
            action: "Built a design system.",
            result: "",
            tags: [],
            itemIds: [scene.itemId],
          }),
        );
        storyId = created.id;
        const story = await getStory(handle.db, scene.ownerId, storyId);
        must(
          await approveStory(
            handle.db,
            scene.ownerId,
            storyId,
            story?.warnings ?? [],
            story?.revision ?? "",
          ),
        );
      });
      // The fake question set links the listed story to its first question.
      const { client, seen } = world.scripted(reply({ suggestedStory: "s1" }));
      expect(must(await submit(s, 1, client)).feedback.suggestedStoryId).toBe(storyId);
      expect(seen[0]?.input).toContain("s1: Design system");
    });

    it("drops the answer when the session is abandoned while it is read", async () => {
      const s = await started();
      const client = buildClient(
        {
          name: "fake",
          complete: async () => {
            must(await abandonSession(handle.db, s.ownerId, s.sessionId));
            return { content: JSON.stringify(reply()), finishReason: "stop", usage: null };
          },
        },
        handle.db,
      );
      expect(code(await submit(s, 1, client))).toBe("conflict");
      expect(await rows(s.sessionId)).toHaveLength(0);
      const before = (await calls(s.ownerId)).length;
      await world.rest();
      expect(code(await submit(s, 1))).toBe("conflict");
      expect(await calls(s.ownerId)).toHaveLength(before);
    });

    it("says an answer is being read, and takes over a claim that died", async () => {
      const s = await started();
      await handle.db.insert(mockTurns).values({
        ownerId: s.ownerId,
        sessionId: s.sessionId,
        seq: 1,
        question: "q",
        isFollowUp: false,
        answer: "first",
      });
      expect(code(await submit(s, 1))).toBe("conflict");
      await handle.db
        .update(mockTurns)
        .set({ createdAt: new Date(Date.now() - AI_PENDING_STALE_MS - 1000) })
        .where(eq(mockTurns.sessionId, s.sessionId));
      must(await submit(s, 1));
      expect(await rows(s.sessionId)).toHaveLength(1);
    });

    it("hides another owner's session", async () => {
      const s = await started();
      const other = await world.scene();
      expect(code(await submit({ ...s, ownerId: other.ownerId }, 1))).toBe("not_found");
    });

    it("sends only the last two turns, and stays in budget at turn 15", async () => {
      const s = await started();
      const long = "long words ".repeat(300).slice(0, ANSWER_MAX_CHARS);
      await handle.db
        .update(jobs)
        .set({
          company: long,
          mustHaves: Array.from({ length: 40 }, () => ({ text: long, skill: null })),
        })
        .where(eq(jobs.id, s.jobId));
      for (let seq = 1; seq <= 14; seq += 1) {
        await handle.db.insert(mockTurns).values({
          ownerId: s.ownerId,
          sessionId: s.sessionId,
          seq,
          question: long,
          isFollowUp: false,
          status: "answered",
          answer: `turn-${String(seq)}-answer ${long}`.slice(0, ANSWER_MAX_CHARS),
          feedback: feedback(),
        });
      }
      // Eight scripted questions are left unused by the fourteen turns only if the set is long.
      await handle.db
        .update(mockTurns)
        .set({ isFollowUp: true })
        .where(and(eq(mockTurns.sessionId, s.sessionId), eq(mockTurns.seq, 14)));
      for (const seq of [2, 4, 6, 8, 10, 12]) {
        await handle.db
          .update(mockTurns)
          .set({ isFollowUp: true })
          .where(and(eq(mockTurns.sessionId, s.sessionId), eq(mockTurns.seq, seq)));
      }
      const { client, seen } = world.scripted(FAKE_FIXTURES.mock_turn);
      must(await submit(s, 15, client, long));
      expect(seen[0]?.input).toContain("turn-13-answer");
      expect(seen[0]?.input).toContain("turn-14-answer");
      expect(seen[0]?.input).not.toContain("turn-12-answer");
      const [call] = await calls(s.ownerId);
      expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
    });
  });
}
