import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AI_PENDING_STALE_MS, GROQ_LIMITS } from "../../src/config/ai.ts";
import { assessFit } from "../../src/features/fit/service.ts";
import { deleteItem } from "../../src/features/profile/service.ts";
import { generateQuestions, getQuestions } from "../../src/features/prep/questions/service.ts";
import { approveStory, createStory, getStory } from "../../src/features/prep/stories/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { aiCalls, interviewQuestionSets, jobs } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

const question = (n: number, extra: Record<string, unknown> = {}) => ({
  text: `Question number ${String(n)}?`,
  kind: "role",
  why: "They want to know.",
  stories: [],
  gap: null,
  ...extra,
});
const answer = (count: number, extra: Record<string, unknown>[] = []) => ({
  questions: [...extra, ...Array.from({ length: count }, (_, i) => question(i + 1))],
});

/** Likely interview questions (task 6.6). Shared by PGlite and real Postgres. */
export function defineQuestionSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`interview questions (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "questions");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const sets = (jobId: string) =>
      handle.db.select().from(interviewQuestionSets).where(eq(interviewQuestionSets.jobId, jobId));
    const calls = (ownerId: string) =>
      handle.db
        .select()
        .from(aiCalls)
        .where(and(eq(aiCalls.ownerId, ownerId), eq(aiCalls.feature, "questions")));
    const withFit = async () => {
      const s = await world.scene();
      must(await assessFit(handle.db, world.fake(), s.ownerId, s.jobId));
      await world.rest();
      return s;
    };
    const approved = async (s: { ownerId: string; itemId: string }, title: string) => {
      const { id } = must(
        await createStory(handle.db, s.ownerId, {
          title,
          situation: "",
          task: "",
          action: "Built a design system.",
          result: "",
          tags: [],
          itemIds: [s.itemId],
        }),
      );
      const story = await getStory(handle.db, s.ownerId, id);
      must(
        await approveStory(handle.db, s.ownerId, id, story?.warnings ?? [], story?.revision ?? ""),
      );
      return id;
    };
    const run = (s: { ownerId: string; jobId: string }, client = world.fake(), key = world.key()) =>
      generateQuestions(handle.db, client, s.ownerId, { jobId: s.jobId, key });

    it("stores the fixture set, with a question for each fit gap", async () => {
      const s = await withFit();
      must(await run(s));
      const { set } = await getQuestions(handle.db, s.ownerId, s.jobId);
      expect(set?.questions.length).toBeGreaterThanOrEqual(10);
      expect(set?.questions.length).toBeLessThanOrEqual(15);
      expect(set?.questions.map((q) => q.gap)).toContain("GraphQL");
      const [call] = await calls(s.ownerId);
      const [row] = await sets(s.jobId);
      expect(row?.aiCallId).toBe(call?.id);
    });

    it("adds a question for a gap the answer left out, and keeps gap questions under the cap", async () => {
      const s = await withFit();
      const { client, seen } = world.scripted(answer(20));
      must(await run(s, client));
      expect(seen[0]?.input).toContain("g1: nice | missing | GraphQL");
      const { set } = await getQuestions(handle.db, s.ownerId, s.jobId);
      expect(set?.questions).toHaveLength(15);
      expect(set?.questions.filter((q) => q.gap === "GraphQL")).toHaveLength(1);
    });

    it("offers only approved stories, and links them by id", async () => {
      const s = await world.scene();
      const id = await approved(s, "Design system");
      must(
        await createStory(handle.db, s.ownerId, {
          title: "Unapproved one",
          situation: "",
          task: "",
          action: "Built a design system.",
          result: "",
          tags: [],
          itemIds: [s.itemId],
        }),
      );
      const { client, seen } = world.scripted(answer(11, [question(0, { stories: ["s1", "s1"] })]));
      must(await run(s, client));
      expect(seen[0]?.input).toContain("s1: Design system");
      expect(seen[0]?.input).not.toContain("Unapproved one");
      expect(seen[0]?.input).not.toContain("ana.private@example.test");
      const { set } = await getQuestions(handle.db, s.ownerId, s.jobId);
      expect(set?.questions[0]?.storyIds).toEqual([id]);
    });

    it("does not offer a story whose entry was deleted after approval", async () => {
      const s = await world.scene();
      await approved(s, "Design system");
      must(await deleteItem(handle.db, s.ownerId, s.itemId));
      const { client, seen } = world.scripted(answer(11));
      must(await run(s, client));
      expect(seen[0]?.input).toContain("Stories: none");
    });

    it("saves nothing for an unknown alias or too few questions", async () => {
      const s = await world.scene();
      for (const bad of [
        answer(11, [question(0, { stories: ["s1"] })]),
        answer(11, [question(0, { gap: "g1" })]),
        answer(4),
        { nonsense: true },
      ]) {
        const { client } = world.scripted(bad);
        expect(code(await run(s, client))).toBe("schema");
        await world.rest();
      }
      expect(await sets(s.jobId)).toHaveLength(0);
    });

    it("makes one set and one call for the same key, sent twice at once", async () => {
      const s = await world.scene();
      const key = world.key();
      const results = await Promise.all([run(s, world.fake(), key), run(s, world.fake(), key)]);
      expect(results.some((r) => r.ok)).toBe(true);
      expect(await sets(s.jobId)).toHaveLength(1);
      expect(await calls(s.ownerId)).toHaveLength(1);
      const again = must(await run(s, world.fake(), key));
      expect(again.existing).toBe(true);
      expect(await calls(s.ownerId)).toHaveLength(1);
    });

    it("keeps the earlier set when a new one fails, and reads the newest", async () => {
      const s = await world.scene();
      must(await run(s));
      await handle.db
        .update(interviewQuestionSets)
        .set({ createdAt: new Date(Date.now() - 60_000) });
      await world.rest();
      const failing = world.scripted({ nonsense: true });
      expect(code(await run(s, failing.client))).toBe("schema");
      expect((await getQuestions(handle.db, s.ownerId, s.jobId)).set).not.toBeNull();
      await world.rest();
      const next = world.scripted({
        questions: answer(10).questions.map((q) => ({ ...q, text: `New ${String(q.text)}` })),
      });
      must(await run(s, next.client));
      const { set } = await getQuestions(handle.db, s.ownerId, s.jobId);
      expect(set?.questions[0]?.text.startsWith("New ")).toBe(true);
    });

    it("shows a set being written, and forgets one that died", async () => {
      const s = await world.scene();
      await handle.db.insert(interviewQuestionSets).values({
        ownerId: s.ownerId,
        jobId: s.jobId,
        questions: { pending: true } as never,
        idempotencyKey: world.key(),
      });
      expect(await getQuestions(handle.db, s.ownerId, s.jobId)).toEqual({
        set: null,
        writing: true,
      });
      await handle.db
        .update(interviewQuestionSets)
        .set({ createdAt: new Date(Date.now() - AI_PENDING_STALE_MS - 1000) })
        .where(eq(interviewQuestionSets.jobId, s.jobId));
      expect((await getQuestions(handle.db, s.ownerId, s.jobId)).writing).toBe(false);
      must(await run(s));
      expect(await sets(s.jobId)).toHaveLength(1);
    });

    it("hides another owner's job", async () => {
      const s = await world.scene();
      const other = await world.scene();
      expect(code(await run({ ownerId: other.ownerId, jobId: s.jobId }))).toBe("not_found");
      must(await run(s));
      expect((await getQuestions(handle.db, other.ownerId, s.jobId)).set).toBeNull();
    });

    it("stays within the request budget with a large job", async () => {
      const s = await withFit();
      const long = "long words ".repeat(60);
      await handle.db
        .update(jobs)
        .set({
          company: long,
          responsibilities: Array.from({ length: 40 }, () => long),
          mustHaves: Array.from({ length: 40 }, () => ({ text: long, skill: null })),
        })
        .where(eq(jobs.id, s.jobId));
      for (let i = 0; i < 3; i += 1) await approved(s, `Story ${long.slice(0, 100)}`);
      const { client } = world.scripted(FAKE_FIXTURES.questions);
      await run(s, client);
      const [call] = await calls(s.ownerId);
      expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
    });
  });
}
