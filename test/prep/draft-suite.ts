import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GROQ_LIMITS } from "../../src/config/ai.ts";
import { createItem } from "../../src/features/profile/service.ts";
import { draftStory } from "../../src/features/prep/stories/draft.ts";
import { getStory, listStories } from "../../src/features/prep/stories/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { aiCalls } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

/** AI drafting of a story (task 6.3). */
export function defineDraftSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`star drafting (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "draft");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const calls = async (ownerId: string) =>
      (await handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, ownerId))).filter(
        (c) => c.feature === "star_draft",
      );

    it("stores the fixture answer as a clean draft linked to the chosen items", async () => {
      const s = await world.scene();
      const { client, seen } = world.scripted(FAKE_FIXTURES.star_draft);
      const { id } = must(
        await draftStory(handle.db, client, s.ownerId, {
          itemIds: [s.itemId],
          note: "Focus on teamwork.",
        }),
      );
      const story = await getStory(handle.db, s.ownerId, id);
      expect(story?.row).toMatchObject({ status: "draft", title: FAKE_FIXTURES.star_draft.title });
      expect(story?.itemIds).toEqual([s.itemId]);
      expect(story?.errors).toEqual([]);
      expect(story?.warnings).toEqual([]);
      const input = seen[0]?.input ?? "";
      expect(input).toContain("i1.b1: Built a design system");
      expect(input).toContain("Focus on teamwork.");
      expect(input).not.toContain("BSc Informatics");
      expect(input).not.toContain("ana.private@example.test");
    });

    it("saves nothing when the answer invents a number, even one from the note", async () => {
      const s = await world.scene();
      const { client } = world.scripted({
        ...FAKE_FIXTURES.star_draft,
        result: "Cut load time by 40%.",
      });
      const result = await draftStory(handle.db, client, s.ownerId, {
        itemIds: [s.itemId],
        note: "We cut load time by 40%.",
      });
      expect(code(result)).toBe("schema");
      expect(result.ok ? "" : result.error.message).toContain("40%");
      expect(await listStories(handle.db, s.ownerId)).toHaveLength(0);
    });

    it("refuses an answer that points at an entry it was not shown", async () => {
      const s = await world.scene();
      const { client } = world.scripted({ ...FAKE_FIXTURES.star_draft, sources: ["i9"] });
      const result = await draftStory(handle.db, client, s.ownerId, {
        itemIds: [s.itemId],
        note: "",
      });
      expect(code(result)).toBe("schema");
      expect(await listStories(handle.db, s.ownerId)).toHaveLength(0);
    });

    it("refuses another owner's item and an empty choice without calling the AI", async () => {
      const s = await world.scene();
      const other = await world.scene();
      for (const itemIds of [[other.itemId], []]) {
        const result = await draftStory(handle.db, world.fake(), s.ownerId, { itemIds, note: "" });
        expect(code(result)).toBe("validation");
      }
      expect(await calls(s.ownerId)).toHaveLength(0);
    });

    it("stays within the request budget with five long entries", async () => {
      const s = await world.scene();
      const itemIds: string[] = [];
      for (let i = 0; i < 5; i += 1) {
        const item = must(
          await createItem(handle.db, s.ownerId, {
            kind: "project",
            title: `Project ${String.fromCharCode(65 + i)}`,
            bullets: Array.from({ length: 20 }, (_, n) => ({
              text: `Marker${String(i)}x${String(n)} ${"long words ".repeat(40)}`,
            })),
          }),
        );
        itemIds.push(item.id);
      }
      const { client, seen } = world.scripted(FAKE_FIXTURES.star_draft);
      must(await draftStory(handle.db, client, s.ownerId, { itemIds, note: "n".repeat(500) }));
      for (let i = 0; i < 5; i += 1) expect(seen[0]?.input).toContain(`Marker${String(i)}x0 `);
      const [call] = await calls(s.ownerId);
      expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
    });
  });
}
