import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteItem, updateItem } from "../../src/features/profile/service.ts";
import {
  approveStory,
  createStory,
  deleteStory,
  getStory,
  listStories,
  saveStory,
} from "../../src/features/prep/stories/service.ts";
import { starStories, starStoryItems } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { BULLET, code, createWorld, must, type World } from "../support/world.ts";

const story = (itemIds: string[], extra: Record<string, unknown> = {}) => ({
  title: "Design system",
  situation: "At Acme the web app had no shared components.",
  task: "I had to give the team one design system.",
  action: BULLET,
  result: "The team used it.",
  tags: [],
  itemIds,
  ...extra,
});

/** STAR bank CRUD and approval (task 6.2). Shared by PGlite and real Postgres. */
export function defineStorySuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`star stories (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "story");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const read = async (ownerId: string, id: string) => {
      const found = await getStory(handle.db, ownerId, id);
      if (!found) throw new Error("no story");
      return found;
    };
    const create = async (s: { ownerId: string; itemId: string }, extra = {}) =>
      must(await createStory(handle.db, s.ownerId, story([s.itemId], extra))).id;

    it("creates a draft linked to its items and lists it only for its owner", async () => {
      const s = await world.scene();
      const id = await create(s);
      const found = await read(s.ownerId, id);
      expect(found.row.status).toBe("draft");
      expect(found.itemIds).toEqual([s.itemId]);
      expect(found.errors).toEqual([]);
      expect(await listStories(handle.db, s.ownerId)).toHaveLength(1);

      const other = await world.scene();
      expect(await getStory(handle.db, other.ownerId, id)).toBeNull();
      expect(await listStories(handle.db, other.ownerId)).toHaveLength(0);
    });

    it("refuses to link another owner's item, on create and on edit", async () => {
      const s = await world.scene();
      const other = await world.scene();
      const result = await createStory(handle.db, s.ownerId, story([other.itemId]));
      expect(code(result)).toBe("validation");
      expect(await listStories(handle.db, s.ownerId)).toHaveLength(0);

      const id = await create(s);
      const found = await read(s.ownerId, id);
      const edit = await saveStory(
        handle.db,
        s.ownerId,
        id,
        story([s.itemId, other.itemId]),
        found.revision,
      );
      expect(code(edit)).toBe("validation");
      expect((await read(s.ownerId, id)).itemIds).toEqual([s.itemId]);
    });

    it("refuses a number the linked items do not back, on create and on edit", async () => {
      const s = await world.scene();
      const bad = story([s.itemId], { result: "Cut load time by 40%." });
      const created = await createStory(handle.db, s.ownerId, bad);
      expect(code(created)).toBe("validation");
      expect(created.ok ? "" : created.error.message).toContain("40%");
      // A story with no linked item has nothing to back a number.
      expect(
        code(await createStory(handle.db, s.ownerId, story([], { result: "Saved 3 days." }))),
      ).toBe("validation");

      const id = await create(s);
      const { revision } = await read(s.ownerId, id);
      expect(code(await saveStory(handle.db, s.ownerId, id, bad, revision))).toBe("validation");
      expect((await read(s.ownerId, id)).row.result).toBe("The team used it.");
    });

    it("approves only with every warning confirmed, and an edit makes it a draft again", async () => {
      const s = await world.scene();
      const id = await create(s, { result: "Google adopted it." });
      const draft = await read(s.ownerId, id);
      expect(draft.warnings).toContain("Google");
      expect(code(await approveStory(handle.db, s.ownerId, id, [], draft.revision))).toBe(
        "validation",
      );
      must(await approveStory(handle.db, s.ownerId, id, ["google"], draft.revision));
      const approved = await read(s.ownerId, id);
      expect(approved.row.status).toBe("approved");

      must(await saveStory(handle.db, s.ownerId, id, story([s.itemId]), approved.revision));
      expect((await read(s.ownerId, id)).row.status).toBe("draft");
      // What was looked at before the edit can no longer be approved or saved over.
      expect(code(await approveStory(handle.db, s.ownerId, id, ["google"], draft.revision))).toBe(
        "conflict",
      );
      expect(
        code(await saveStory(handle.db, s.ownerId, id, story([s.itemId]), draft.revision)),
      ).toBe("conflict");
    });

    it("checks the bank again at approval", async () => {
      const s = await world.scene();
      const id = await create(s);
      const before = await read(s.ownerId, id);
      await handle.db.update(starStories).set({ result: "Saved 12 days." });
      const changed = await read(s.ownerId, id);
      expect(changed.errors.join()).toContain("12");
      expect(code(await approveStory(handle.db, s.ownerId, id, [], changed.revision))).toBe(
        "validation",
      );
      expect(before.revision).not.toBe(changed.revision);
    });

    const approve = async (ownerId: string, id: string) => {
      const found = await read(ownerId, id);
      must(await approveStory(handle.db, ownerId, id, found.warnings, found.revision));
    };

    it("asks for a new approval when a linked entry is deleted", async () => {
      const s = await world.scene();
      const id = await create(s);
      await approve(s.ownerId, id);
      expect(await read(s.ownerId, id)).toMatchObject({ approved: true, needsReview: false });
      must(await deleteItem(handle.db, s.ownerId, s.itemId));
      expect(await read(s.ownerId, id)).toMatchObject({ approved: false, needsReview: true });
      await approve(s.ownerId, id);
      expect(await read(s.ownerId, id)).toMatchObject({ approved: true, needsReview: false });
    });

    it("asks again when the bank stops backing a name, and not for an unrelated edit", async () => {
      const s = await world.scene();
      const id = await create(s);
      await approve(s.ownerId, id);
      const edit = (title: string, org: string) =>
        updateItem(handle.db, s.ownerId, s.itemId, {
          kind: "experience",
          title,
          org,
          startDate: "2021-03",
          isCurrent: true,
          bullets: [{ text: BULLET }],
        });
      must(await edit("Web Engineer", "Acme"));
      expect((await read(s.ownerId, id)).approved).toBe(true);
      must(await edit("Web Engineer", "Globex"));
      const after = await read(s.ownerId, id);
      expect(after.warnings).toContain("Acme");
      expect(after).toMatchObject({ approved: false, needsReview: true });
    });

    it("drops the link when the item is deleted", async () => {
      const s = await world.scene();
      const id = await create(s);
      must(await deleteItem(handle.db, s.ownerId, s.itemId));
      expect((await read(s.ownerId, id)).itemIds).toEqual([]);
    });

    it("deletes only the owner's story, with its links", async () => {
      const s = await world.scene();
      const other = await world.scene();
      const id = await create(s);
      expect(code(await deleteStory(handle.db, other.ownerId, id))).toBe("not_found");
      expect(code(await saveStory(handle.db, other.ownerId, id, story([other.itemId]), "x"))).toBe(
        "not_found",
      );
      expect(code(await approveStory(handle.db, other.ownerId, id, [], "x"))).toBe("not_found");
      must(await deleteStory(handle.db, s.ownerId, id));
      expect(await getStory(handle.db, s.ownerId, id)).toBeNull();
      expect(
        await handle.db.select().from(starStoryItems).where(eq(starStoryItems.storyId, id)),
      ).toHaveLength(0);
    });
  });
}
