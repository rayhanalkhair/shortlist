import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addAnswer,
  listAnswers,
  moveAnswer,
  removeAnswer,
  updateAnswer,
} from "../../src/features/apply/answers/service.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

/** The reusable answers (S19). */
export function defineAnswerBankSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`answer bank (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;
    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, `answers-${label}-`);
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const add = (ownerId: string, labelText: string, key = "custom" as const) =>
      addAnswer(handle.db, ownerId, { key, label: labelText, text: `${labelText} text` });
    const labels = async (ownerId: string) =>
      (await listAnswers(handle.db, ownerId)).map((a) => a.label);

    it("adds in order, trimmed, and edits", async () => {
      const { ownerId } = await world.scene();
      const first = must(
        await addAnswer(handle.db, ownerId, {
          key: "notice_period",
          label: " Notice period ",
          text: " One month. ",
        }),
      );
      must(await add(ownerId, "Second"));
      expect(await labels(ownerId)).toEqual(["Notice period", "Second"]);
      must(await updateAnswer(handle.db, ownerId, first.id, { label: "Notice", text: "30 days." }));
      const [row] = await listAnswers(handle.db, ownerId);
      expect(row).toMatchObject({ key: "notice_period", label: "Notice", text: "30 days." });
    });

    it("refuses a second answer of a fixed kind", async () => {
      const { ownerId } = await world.scene();
      const input = { key: "availability" as const, label: "Availability", text: "Now." };
      must(await addAnswer(handle.db, ownerId, input));
      expect(code(await addAnswer(handle.db, ownerId, input))).toBe("conflict");
    });

    it("reorders and stops at the ends", async () => {
      const { ownerId } = await world.scene();
      const a = must(await add(ownerId, "A"));
      must(await add(ownerId, "B"));
      const c = must(await add(ownerId, "C"));
      must(await moveAnswer(handle.db, ownerId, c.id, "up"));
      expect(await labels(ownerId)).toEqual(["A", "C", "B"]);
      must(await moveAnswer(handle.db, ownerId, a.id, "up"));
      expect(await labels(ownerId)).toEqual(["A", "C", "B"]);
      must(await removeAnswer(handle.db, ownerId, c.id));
      must(await add(ownerId, "D"));
      expect(await labels(ownerId)).toEqual(["A", "B", "D"]);
    });

    it("keeps another owner out", async () => {
      const mine = await world.scene();
      const theirs = await world.scene();
      const a = must(await add(mine.ownerId, "Mine"));
      const other = theirs.ownerId;
      expect(code(await updateAnswer(handle.db, other, a.id, { label: "x", text: "y" }))).toBe(
        "not_found",
      );
      expect(code(await moveAnswer(handle.db, other, a.id, "up"))).toBe("not_found");
      expect(code(await removeAnswer(handle.db, other, a.id))).toBe("not_found");
      expect(await labels(mine.ownerId)).toEqual(["Mine"]);
      expect(await labels(other)).toEqual([]);
    });
  });
}
