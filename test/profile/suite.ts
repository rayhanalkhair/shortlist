import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addSkills,
  createItem,
  deleteItem,
  getBank,
  moveItem,
  removeSkill,
  updateItem,
  upsertProfile,
} from "../../src/features/profile/service.ts";
import type { ItemInput } from "../../src/features/profile/schema.ts";
import { profileItems, user } from "../../src/lib/db/schema/index.ts";
import type { Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Unwrap a service result or fail the test with the error. */
function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}

const job = (title: string, over: Partial<ItemInput> = {}): ItemInput => ({
  kind: "experience",
  title,
  org: null,
  location: null,
  startDate: null,
  endDate: null,
  isCurrent: false,
  bullets: [],
  tags: [],
  ...over,
});

/**
 * Profile service tests (S2 at service level). Shared by PGlite (always) and real Postgres
 * (when TEST_PG_URL is set), the same way as the DB constraint suite.
 */
export function defineProfileSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`profile service (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;

    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const newOwner = async () => {
      n += 1;
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `profile${String(n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };

    const titles = async (ownerId: string, kind = "experience") =>
      (await getBank(handle.db, ownerId)).items.filter((i) => i.kind === kind).map((i) => i.title);

    describe("owner scoping", () => {
      it("never shows, edits, moves or deletes another owner's data", async () => {
        const a = await newOwner();
        const b = await newOwner();
        const item = must(
          await createItem(handle.db, a, job("A job", { bullets: [{ text: "x" }] })),
        );
        must(await createItem(handle.db, a, job("A second")));
        must(await addSkills(handle.db, a, [{ name: "Go", category: null }]));
        must(await upsertProfile(handle.db, a, { fullName: "Ana" }));

        const bank = await getBank(handle.db, b);
        expect(bank.profile).toBeNull();
        expect(bank.items).toEqual([]);
        expect(bank.skills).toEqual([]);

        const edit = await updateItem(handle.db, b, item.id, job("Hijacked"));
        expect(edit.ok ? null : edit.error.code).toBe("not_found");
        const move = await moveItem(handle.db, b, item.id, "down");
        expect(move.ok ? null : move.error.code).toBe("not_found");
        const del = await deleteItem(handle.db, b, item.id);
        expect(del.ok ? null : del.error.code).toBe("not_found");

        // Untouched for A.
        expect(await titles(a)).toEqual(["A job", "A second"]);
      });

      it("lets two owners hold the same skill name", async () => {
        const a = await newOwner();
        const b = await newOwner();
        must(await addSkills(handle.db, a, [{ name: "Rust", category: null }]));
        must(await addSkills(handle.db, b, [{ name: "rust", category: null }]));
        expect((await getBank(handle.db, a)).skills).toHaveLength(1);
        expect((await getBank(handle.db, b)).skills).toHaveLength(1);
      });

      it("returns not_found, not a crash, for an unknown item id", async () => {
        const a = await newOwner();
        const unknown = "00000000-0000-4000-8000-000000000000";
        const res = await updateItem(handle.db, a, unknown, job("x"));
        expect(res.ok ? null : res.error.code).toBe("not_found");
      });
    });

    describe("profile header", () => {
      it("keeps one row per owner and updates it in place", async () => {
        const a = await newOwner();
        must(await upsertProfile(handle.db, a, { fullName: "Ana", headline: "Dev" }));
        must(
          await upsertProfile(handle.db, a, {
            fullName: "Ana P",
            links: [{ label: "Site", url: "https://a.test" }],
          }),
        );
        const { profile } = await getBank(handle.db, a);
        expect(profile?.fullName).toBe("Ana P");
        expect(profile?.links).toEqual([{ label: "Site", url: "https://a.test" }]);
        // A field left out of the second call is cleared: the form always sends the whole header.
        expect(profile?.headline).toBeNull();
      });
    });

    describe("items and bullets", () => {
      it("gives every bullet a stable uuid and appends items at the end of their kind", async () => {
        const a = await newOwner();
        const first = must(
          await createItem(handle.db, a, job("One", { bullets: [{ text: "a" }, { text: "b" }] })),
        );
        const second = must(await createItem(handle.db, a, job("Two")));
        const project = must(await createItem(handle.db, a, job("P", { kind: "project" })));
        expect(first.bullets.map((b) => b.text)).toEqual(["a", "b"]);
        for (const b of first.bullets) expect(b.id).toMatch(UUID);
        expect(new Set(first.bullets.map((b) => b.id)).size).toBe(2);
        expect([first.sortOrder, second.sortOrder]).toEqual([0, 1]);
        expect(project.sortOrder).toBe(0); // its own kind starts at 0
      });

      it("keeps a bullet's id when its text is edited, and when bullets are reordered", async () => {
        const a = await newOwner();
        const item = must(
          await createItem(
            handle.db,
            a,
            job("J", { bullets: [{ text: "a" }, { text: "b" }, { text: "c" }] }),
          ),
        );
        const [ba, bb, bc] = item.bullets;
        if (!ba || !bb || !bc) throw new Error("bullets missing");

        // Edit b's text, move c to the front, drop a, add a new one.
        const edited = must(
          await updateItem(
            handle.db,
            a,
            item.id,
            job("J", {
              bullets: [{ id: bc.id, text: "c" }, { id: bb.id, text: "b edited" }, { text: "d" }],
            }),
          ),
        );
        expect(edited.bullets.map((b) => b.text)).toEqual(["c", "b edited", "d"]);
        expect(edited.bullets[0]?.id).toBe(bc.id);
        expect(edited.bullets[1]?.id).toBe(bb.id);
        const newId = edited.bullets[2]?.id ?? "";
        expect(newId).toMatch(UUID);
        expect([ba.id, bb.id, bc.id]).not.toContain(newId);
        // The removed bullet's id is gone for good.
        expect(edited.bullets.map((b) => b.id)).not.toContain(ba.id);
      });

      it("does not trust a client-supplied bullet id that the item does not own", async () => {
        const a = await newOwner();
        const one = must(
          await createItem(handle.db, a, job("One", { bullets: [{ text: "mine" }] })),
        );
        const two = must(
          await createItem(handle.db, a, job("Two", { bullets: [{ text: "other" }] })),
        );
        const foreign = two.bullets[0]?.id ?? "";
        const made = "11111111-1111-4111-8111-111111111111";
        const res = must(
          await updateItem(
            handle.db,
            a,
            one.id,
            job("One", {
              bullets: [
                { id: foreign, text: "x" },
                { id: made, text: "y" },
              ],
            }),
          ),
        );
        const ids = res.bullets.map((b) => b.id);
        expect(ids).not.toContain(foreign);
        expect(ids).not.toContain(made);
        for (const id of ids) expect(id).toMatch(UUID);
      });

      it("stores YYYY-MM dates as the first of the month and clears the end date for a current role", async () => {
        const a = await newOwner();
        const item = must(
          await createItem(handle.db, a, job("J", { startDate: "2021-03", endDate: "2022-06" })),
        );
        expect(item.startDate).toBe("2021-03-01");
        expect(item.endDate).toBe("2022-06-01");
        const current = must(
          await updateItem(
            handle.db,
            a,
            item.id,
            job("J", { startDate: "2021-03", endDate: "2022-06", isCurrent: true }),
          ),
        );
        expect(current.isCurrent).toBe(true);
        expect(current.endDate).toBeNull();
      });

      it("deletes an item and closes the gap", async () => {
        const a = await newOwner();
        const x = must(await createItem(handle.db, a, job("X")));
        must(await createItem(handle.db, a, job("Y")));
        must(await createItem(handle.db, a, job("Z")));
        must(await deleteItem(handle.db, a, x.id));
        const items = (await getBank(handle.db, a)).items;
        expect(items.map((i) => [i.title, i.sortOrder])).toEqual([
          ["Y", 0],
          ["Z", 1],
        ]);
      });
    });

    describe("reorder", () => {
      it("moves an item up or down within its kind and keeps sort orders contiguous", async () => {
        const a = await newOwner();
        const x = must(await createItem(handle.db, a, job("X")));
        const y = must(await createItem(handle.db, a, job("Y")));
        const z = must(await createItem(handle.db, a, job("Z")));
        must(await createItem(handle.db, a, job("Proj", { kind: "project" })));

        must(await moveItem(handle.db, a, z.id, "up"));
        expect(await titles(a)).toEqual(["X", "Z", "Y"]);
        must(await moveItem(handle.db, a, x.id, "down"));
        expect(await titles(a)).toEqual(["Z", "X", "Y"]);
        const rows = (await getBank(handle.db, a)).items.filter((i) => i.kind === "experience");
        expect(rows.map((r) => r.sortOrder)).toEqual([0, 1, 2]);
        expect(rows.map((r) => r.id)).toContain(y.id);
        expect(await titles(a, "project")).toEqual(["Proj"]);
      });

      it("is a no-op at either end and never reorders other items", async () => {
        const a = await newOwner();
        const x = must(await createItem(handle.db, a, job("X")));
        const y = must(await createItem(handle.db, a, job("Y")));
        must(await moveItem(handle.db, a, x.id, "up"));
        must(await moveItem(handle.db, a, y.id, "down"));
        expect(await titles(a)).toEqual(["X", "Y"]);
      });

      it("gives equal sort orders a deterministic order and repairs them on the first move", async () => {
        const a = await newOwner();
        const ids: string[] = [];
        for (const t of ["P", "Q", "R"]) ids.push(must(await createItem(handle.db, a, job(t))).id);
        // Force a three-way tie, as a bad import or manual edit could.
        await handle.db
          .update(profileItems)
          .set({ sortOrder: 5 })
          .where(eq(profileItems.ownerId, a));
        const before = await titles(a);
        expect(await titles(a)).toEqual(before); // stable across reads

        const last = (await getBank(handle.db, a)).items.at(-1);
        if (!last) throw new Error("no items");
        must(await moveItem(handle.db, a, last.id, "up"));
        const rows = (await getBank(handle.db, a)).items;
        expect(rows.map((r) => r.sortOrder)).toEqual([0, 1, 2]);
        expect(new Set(rows.map((r) => r.title))).toEqual(new Set(["P", "Q", "R"]));
        expect(ids).toHaveLength(3);
      });
    });

    describe("skills", () => {
      it("merges names case-insensitively and ignores surrounding whitespace", async () => {
        const a = await newOwner();
        must(await addSkills(handle.db, a, [{ name: "TypeScript", category: null }]));
        must(
          await addSkills(handle.db, a, [
            { name: "typescript", category: null },
            { name: "  TYPESCRIPT ", category: null },
          ]),
        );
        const skills = (await getBank(handle.db, a)).skills;
        expect(skills.map((s) => s.name)).toEqual(["TypeScript"]);
      });

      it("merges duplicates inside one call and fills a missing category from the new copy", async () => {
        const a = await newOwner();
        must(await addSkills(handle.db, a, [{ name: "React", category: null }]));
        const result = must(
          await addSkills(handle.db, a, [
            { name: "react", category: "Frameworks" },
            { name: "Vue", category: null },
            { name: "VUE", category: "Frameworks" },
          ]),
        );
        expect(result.map((s) => s.name).sort()).toEqual(["React", "Vue"]);
        const bank = (await getBank(handle.db, a)).skills;
        expect(bank.find((s) => s.name === "React")?.category).toBe("Frameworks");
        expect(bank.find((s) => s.name === "Vue")?.category).toBe("Frameworks");
      });

      it("keeps an existing category over a new one", async () => {
        const a = await newOwner();
        must(await addSkills(handle.db, a, [{ name: "Go", category: "Languages" }]));
        must(await addSkills(handle.db, a, [{ name: "go", category: "Other" }]));
        expect((await getBank(handle.db, a)).skills[0]?.category).toBe("Languages");
      });

      it("removes a skill by id, for its owner only", async () => {
        const a = await newOwner();
        const b = await newOwner();
        const [skill] = must(await addSkills(handle.db, a, [{ name: "Elm", category: null }]));
        if (!skill) throw new Error("no skill");
        const denied = await removeSkill(handle.db, b, skill.id);
        expect(denied.ok ? null : denied.error.code).toBe("not_found");
        must(await removeSkill(handle.db, a, skill.id));
        expect((await getBank(handle.db, a)).skills).toEqual([]);
      });
    });
  });
}
