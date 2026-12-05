import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GROQ_LIMITS } from "../../src/config/ai.ts";
import { getLatestReview, reviewResume } from "../../src/features/reviews/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { aiCalls, resumeVersions, reviews } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

/** The AI critic (task 5.1). Shared by PGlite and real Postgres. */
export function defineReviewSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`review service (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "review");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const calls = async (ownerId: string) =>
      (await handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, ownerId))).filter(
        (c) => c.feature === "critic",
      );

    it("refuses a draft without calling the AI", async () => {
      const s = await world.scene();
      const id = await world.draftResume(s);
      const result = await reviewResume(handle.db, world.fake(), s.ownerId, id);
      expect(code(result)).toBe("conflict");
      expect(await calls(s.ownerId)).toHaveLength(0);
    });

    it("stores a frozen version's review as type ai, with targets named in words", async () => {
      const s = await world.scene();
      const id = await world.frozenResume(s);
      must(await reviewResume(handle.db, world.fake(), s.ownerId, id));
      const review = await getLatestReview(handle.db, s.ownerId, id);
      expect(review).toMatchObject({
        type: "ai",
        resumeVersionId: id,
        score: FAKE_FIXTURES.critic.score,
        summary: FAKE_FIXTURES.critic.summary,
      });
      expect(review?.items[0]?.target).toBe("Frontend Engineer, bullet 1");
      expect(review?.items[1]?.target).toBeNull();
      const [call] = await calls(s.ownerId);
      expect(review?.aiCallId).toBe(call?.id);
    });

    it("clamps the score, drops an unknown target and orders items by severity", async () => {
      const s = await world.scene();
      const id = await world.frozenResume(s);
      const item = (severity: string, targetRef: string | null) => ({
        section: "experience",
        targetRef,
        severity,
        issue: `An issue of ${severity} severity.`,
        suggestion: "Change it.",
      });
      const { client } = world.scripted({
        score: 140,
        summary: "Fine.",
        items: [item("low", "i9.b9"), item("high", "i1"), item("medium", null)],
      });
      must(await reviewResume(handle.db, client, s.ownerId, id));
      const review = await getLatestReview(handle.db, s.ownerId, id);
      expect(review?.score).toBe(100);
      expect(review?.items.map((i) => [i.severity, i.target])).toEqual([
        ["high", "Frontend Engineer"],
        ["medium", null],
        ["low", null],
      ]);
    });

    it("never sends contact details, and trims only bullets to stay in the request budget", async () => {
      const s = await world.scene();
      const id = await world.draftResume(s);
      const [row] = await handle.db.select().from(resumeVersions).where(eq(resumeVersions.id, id));
      const doc = row?.content as {
        summary: string;
        skills: string[];
        sections: { items: { title: string; bullets: unknown[] }[] }[];
      };
      const first = doc.sections[0]?.items[0];
      if (!first) throw new Error("no item");
      first.bullets = Array.from({ length: 60 }, (_, i) => ({
        text: `Bullet ${String(i)} ${"long words ".repeat(60)}`,
        sourceBulletIds: [],
      }));
      await handle.db
        .update(resumeVersions)
        .set({ content: doc, status: "frozen", frozenAt: new Date() })
        .where(eq(resumeVersions.id, id));

      const { client, seen } = world.scripted(FAKE_FIXTURES.critic);
      must(await reviewResume(handle.db, client, s.ownerId, id));
      const input = seen[0]?.input ?? "";
      expect(input).toContain("Bullet 0 ");
      expect(input).not.toContain("Bullet 59 ");
      for (const part of [first.title, "BSc Informatics", "TypeScript", "React", doc.summary]) {
        expect(input, part).toContain(part);
      }
      expect(input).not.toContain("ana.private@example.test");
      expect(input).not.toContain("+62 812 0000");
      const [call] = await calls(s.ownerId);
      expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
    });

    it("keeps the earlier review on a re-run, and reads the newest", async () => {
      const s = await world.scene();
      const id = await world.frozenResume(s);
      must(await reviewResume(handle.db, world.fake(), s.ownerId, id));
      await handle.db.update(reviews).set({ createdAt: new Date(Date.now() - 60_000) });
      const { client } = world.scripted({ ...FAKE_FIXTURES.critic, score: 40 });
      must(await reviewResume(handle.db, client, s.ownerId, id));
      expect((await getLatestReview(handle.db, s.ownerId, id))?.score).toBe(40);
      const all = await handle.db.select().from(reviews).where(eq(reviews.resumeVersionId, id));
      expect(all).toHaveLength(2);
    });

    it("writes nothing when the call fails, and hides another owner's version", async () => {
      const s = await world.scene();
      const id = await world.frozenResume(s);
      const { client } = world.scripted({ nonsense: true });
      expect(code(await reviewResume(handle.db, client, s.ownerId, id))).toBe("schema");
      expect(await getLatestReview(handle.db, s.ownerId, id)).toBeNull();

      const other = await world.scene();
      expect(code(await reviewResume(handle.db, world.fake(), other.ownerId, id))).toBe(
        "not_found",
      );
      must(await reviewResume(handle.db, world.fake(), s.ownerId, id));
      expect(await getLatestReview(handle.db, other.ownerId, id)).toBeNull();
    });
  });
}
