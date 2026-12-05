import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GROQ_LIMITS } from "../../src/config/ai.ts";
import { getMock, startSession } from "../../src/features/prep/mock/service.ts";
import { submitAnswer } from "../../src/features/prep/mock/answer.ts";
import { finishSession } from "../../src/features/prep/mock/summary.ts";
import { generateQuestions } from "../../src/features/prep/questions/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { buildClient } from "../../src/lib/ai/client.ts";
import { aiCalls, mockTurns } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";
import { feedback } from "./suite.ts";

/** The summary at the end (task 7.4). Shared by PGlite and real Postgres. */
export function defineSummarySuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`mock interview summary (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "summary");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const started = async (turns: number) => {
      const s = await world.scene();
      must(
        await generateQuestions(handle.db, world.fake(), s.ownerId, {
          jobId: s.jobId,
          key: world.key(),
        }),
      );
      const { id } = must(await startSession(handle.db, s.ownerId, s.jobId));
      for (let seq = 1; seq <= turns; seq += 1) {
        await handle.db.insert(mockTurns).values({
          ownerId: s.ownerId,
          sessionId: id,
          seq,
          question: `Question ${String(seq)}?`,
          isFollowUp: false,
          status: "answered",
          answer: `secret-answer-${String(seq)}`,
          feedback: {
            ...feedback(),
            fixes: [1, 2, 3].map((n) =>
              `fix-${String(seq)}-${String(n)} ${"words ".repeat(60)}`.slice(0, 300),
            ),
          },
        });
      }
      await world.rest();
      return { ...s, sessionId: id };
    };
    const calls = (ownerId: string) =>
      handle.db
        .select()
        .from(aiCalls)
        .where(and(eq(aiCalls.ownerId, ownerId), eq(aiCalls.feature, "mock_summary")));

    it("finishes with the fixture summary", async () => {
      const s = await started(3);
      must(await finishSession(handle.db, world.fake(), s.ownerId, s.sessionId));
      const view = await getMock(handle.db, s.ownerId, s.jobId);
      expect(view.session?.status).toBe("finished");
      expect(view.session?.finishedAt).not.toBeNull();
      expect(view.session?.summary).toEqual(FAKE_FIXTURES.mock_summary);
      expect(view.next).toBeNull();
    });

    it("sends only the last 20 turns' fixes and scores, within budget at 30 turns", async () => {
      const s = await started(30);
      const { client, seen } = world.scripted({
        overall: "Fine.",
        top3Fixes: ["a", "b", "c", "d"],
        readiness: "medium",
      });
      must(await finishSession(handle.db, client, s.ownerId, s.sessionId));
      const input = seen[0]?.input ?? "";
      expect(input).toContain("fix-11-1");
      expect(input).toContain("fix-30-3");
      expect(input).not.toContain("fix-10-1");
      expect(input).toContain("structure 3, specificity 4");
      expect(input).not.toContain("secret-answer");
      expect(input).not.toContain("Question 30?");
      const [call] = await calls(s.ownerId);
      expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
      const view = await getMock(handle.db, s.ownerId, s.jobId);
      expect(view.session?.summary?.top3Fixes).toEqual(["a", "b", "c"]);
    });

    it("stays open when the call fails", async () => {
      const s = await started(1);
      const { client } = world.scripted({ nonsense: true });
      expect(code(await finishSession(handle.db, client, s.ownerId, s.sessionId))).toBe("schema");
      expect((await getMock(handle.db, s.ownerId, s.jobId)).session?.status).toBe("active");
    });

    it("makes one call for two finishes at once, and none after", async () => {
      const s = await started(1);
      const finish = () => finishSession(handle.db, world.fake(), s.ownerId, s.sessionId);
      const both = await Promise.all([finish(), finish()]);
      expect(both.some((r) => r.ok)).toBe(true);
      expect(await calls(s.ownerId)).toHaveLength(1);
      must(await finish());
      expect(await calls(s.ownerId)).toHaveLength(1);
    });

    const during = (work: () => Promise<void>) =>
      buildClient(
        {
          name: "fake",
          complete: async () => {
            await work();
            return {
              content: JSON.stringify(FAKE_FIXTURES.mock_summary),
              finishReason: "stop",
              usage: null,
            };
          },
        },
        handle.db,
      );

    it("takes no new answer while the summary is being written", async () => {
      const s = await started(1);
      let refused: string | null = null;
      const client = during(async () => {
        const result = await submitAnswer(handle.db, world.fake(), s.ownerId, {
          sessionId: s.sessionId,
          seq: 2,
          answer: "Too late.",
        });
        refused = code(result);
      });
      must(await finishSession(handle.db, client, s.ownerId, s.sessionId));
      expect(refused).toBe("conflict");
      const turns = await handle.db
        .select()
        .from(mockTurns)
        .where(eq(mockTurns.sessionId, s.sessionId));
      expect(turns).toHaveLength(1);
      const answers = await handle.db
        .select()
        .from(aiCalls)
        .where(and(eq(aiCalls.ownerId, s.ownerId), eq(aiCalls.feature, "mock_turn")));
      expect(answers).toHaveLength(0);
    });

    it("stays open when an answer arrived that the summary did not see", async () => {
      const s = await started(1);
      const client = during(async () => {
        await handle.db.insert(mockTurns).values({
          ownerId: s.ownerId,
          sessionId: s.sessionId,
          seq: 2,
          question: "q",
          isFollowUp: false,
          status: "answered",
          answer: "slipped in",
          feedback: feedback(),
        });
      });
      expect(code(await finishSession(handle.db, client, s.ownerId, s.sessionId))).toBe("conflict");
      expect((await getMock(handle.db, s.ownerId, s.jobId)).session?.status).toBe("active");
    });

    it("needs an answer, waits for one being read, and hides another owner's", async () => {
      const empty = await started(0);
      const finish = (ownerId: string, sessionId: string) =>
        finishSession(handle.db, world.fake(), ownerId, sessionId);
      expect(code(await finish(empty.ownerId, empty.sessionId))).toBe("validation");
      const s = await started(1);
      expect(code(await finish(empty.ownerId, s.sessionId))).toBe("not_found");
      await handle.db.insert(mockTurns).values({
        ownerId: s.ownerId,
        sessionId: s.sessionId,
        seq: 2,
        question: "q",
        isFollowUp: false,
        answer: "being read",
      });
      expect(code(await finish(s.ownerId, s.sessionId))).toBe("conflict");
      expect(await calls(s.ownerId)).toHaveLength(0);
    });
  });
}
