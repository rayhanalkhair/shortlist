import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LetterEdit } from "../../src/features/cover-letters/schema.ts";
import {
  freezeLetter,
  generateLetter,
  getLetter,
  letterRevision,
  listLetters,
  saveLetter,
} from "../../src/features/cover-letters/service.ts";
import {
  createItem,
  getBank,
  updateItem,
  upsertProfile,
} from "../../src/features/profile/service.ts";
import {
  freezeVersion,
  getVersion,
  revisionOf,
  tailorResume,
} from "../../src/features/resumes/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { aiCalls, coverLetters } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { BULLET, code, createWorld, must, type World } from "../support/world.ts";

/** Cover letters (task 5.4, S10). Shared by PGlite and real Postgres. */
export function defineCoverLetterSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`cover letter service (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "letter");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const ready = async () => {
      const s = await world.scene();
      const resumeId = await world.frozenResume(s);
      return { ...s, resumeId, key: world.key() };
    };
    type Scene = Awaited<ReturnType<typeof ready>>;
    const make = async (s: Scene, ai = world.fake()) =>
      must(await generateLetter(handle.db, ai, s.ownerId, { jobId: s.jobId, key: s.key })).id;
    const doc = async (s: Scene, id: string) => {
      const letter = await getLetter(handle.db, s.ownerId, id);
      if (!letter?.doc) throw new Error("no document");
      return letter.doc;
    };
    const revision = async (s: Scene, id: string) => letterRevision(await doc(s, id));
    const unchanged = async (s: Scene, id: string): Promise<LetterEdit> => {
      const d = await doc(s, id);
      return {
        greeting: d.greeting,
        paragraphs: d.paragraphs.map((p, index) => ({ index, text: p.text })),
        closing: d.closing,
      };
    };
    const save = async (s: Scene, id: string, edit: LetterEdit) =>
      saveLetter(handle.db, s.ownerId, id, edit, await revision(s, id));
    const freeze = async (s: Scene, id: string, seen: string[] = []) =>
      freezeLetter(handle.db, s.ownerId, id, seen, await revision(s, id));
    const rows = (s: Scene) =>
      handle.db.select().from(coverLetters).where(eq(coverLetters.ownerId, s.ownerId));
    const calls = async (s: Scene) =>
      (await handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, s.ownerId))).filter(
        (c) => c.feature === "cover_letter",
      );
    const answer = (text: string, sources = ["i1.b1"]) => ({
      ...FAKE_FIXTURES.cover_letter,
      paragraphs: [{ text, sources }],
    });
    const dbError = async (query: Promise<unknown>) => {
      const error = await query.then(
        () => null,
        (e: unknown) => e as Error & { cause?: Error },
      );
      return `${error?.message ?? "no error"} ${error?.cause?.message ?? ""}`;
    };

    it("needs a frozen resume for the job, and makes no call without one", async () => {
      const s = await world.scene();
      await world.draftResume(s);
      const result = await generateLetter(handle.db, world.fake(), s.ownerId, {
        jobId: s.jobId,
        key: world.key(),
      });
      expect(code(result)).toBe("validation");
      expect(
        (await handle.db.select().from(coverLetters)).filter((r) => r.ownerId === s.ownerId),
      ).toHaveLength(0);
    });

    it("writes a draft tied to the resume, with bank source ids and a header copy", async () => {
      const s = await ready();
      const id = await make(s);
      const letter = await getLetter(handle.db, s.ownerId, id);
      expect(letter?.row).toMatchObject({
        status: "draft",
        version: 1,
        resumeVersionId: s.resumeId,
        warnings: [],
      });
      expect(letter?.doc?.header.fullName).toBe("Ana Putri");
      expect(letter?.doc?.paragraphs[1]?.sourceIds).toHaveLength(1);
      const [call] = await calls(s);
      expect(letter?.row.aiCallId).toBe(call?.id);
    });

    it("sends no contact details to the model", async () => {
      const s = await ready();
      const { client, seen } = world.scripted(FAKE_FIXTURES.cover_letter);
      await make(s, client);
      expect(seen[0]?.input).toContain(BULLET);
      expect(seen[0]?.input).toContain("Ana Putri");
      expect(seen[0]?.input).not.toContain("ana.private@example.test");
      expect(seen[0]?.input).not.toContain("+62 812 0000");
    });

    it("returns the same row for the same key without a second call", async () => {
      const s = await ready();
      const first = await generateLetter(handle.db, world.fake(), s.ownerId, {
        jobId: s.jobId,
        key: s.key,
      });
      const again = await generateLetter(handle.db, world.fake(), s.ownerId, {
        jobId: s.jobId,
        key: s.key,
      });
      expect(must(again)).toEqual({ id: must(first).id, existing: true });
      expect(await rows(s)).toHaveLength(1);
      expect(await calls(s)).toHaveLength(1);
    });

    it("saves nothing on an invented number or source, and frees the key", async () => {
      const s = await ready();
      for (const bad of [answer("I led 40 engineers."), answer("I built tools.", ["i7.b1"])]) {
        const { client } = world.scripted(bad);
        const result = await generateLetter(handle.db, client, s.ownerId, {
          jobId: s.jobId,
          key: s.key,
        });
        expect(code(result)).toBe("schema");
        expect(await rows(s)).toHaveLength(0);
        await world.rest();
      }
      await make(s);
    });

    it("keeps an invented employer as a warning that freezing must acknowledge", async () => {
      const s = await ready();
      const { client } = world.scripted(answer("At Initech I built a design system."));
      const id = await make(s, client);
      expect((await getLetter(handle.db, s.ownerId, id))?.row.warnings).toEqual(["Initech"]);
      expect(code(await freeze(s, id))).toBe("validation");
      must(await freeze(s, id, ["initech"]));
    });

    it("re-checks an edit, keeps sources, and refuses a stale revision", async () => {
      const s = await ready();
      const id = await make(s);
      const edit = await unchanged(s, id);
      const before = await revision(s, id);
      expect(code(await save(s, id, { ...edit, closing: "After 9 years," }))).toBe("validation");
      expect(code(await save(s, id, { ...edit, paragraphs: [{ index: 9, text: "New." }] }))).toBe(
        "validation",
      );

      const kept = edit.paragraphs
        .slice(1)
        .map((p) => ({ ...p, text: "I built a design system." }));
      must(await save(s, id, { ...edit, paragraphs: kept }));
      const after = await doc(s, id);
      expect(after.paragraphs).toHaveLength(1);
      expect(after.paragraphs[0]?.sourceIds).toHaveLength(1);

      expect(code(await saveLetter(handle.db, s.ownerId, id, edit, before))).toBe("conflict");
      expect(code(await freezeLetter(handle.db, s.ownerId, id, [], before))).toBe("conflict");
    });

    it("refuses to freeze once the profile no longer backs the letter", async () => {
      const s = await ready();
      const id = await make(s);
      must(
        await updateItem(handle.db, s.ownerId, s.itemId, {
          kind: "experience",
          title: "Frontend Engineer",
          org: "Acme",
          startDate: "2021-03",
          isCurrent: true,
          bullets: [{ text: "Something else entirely." }],
        }),
      );
      expect(code(await freeze(s, id))).toBe("validation");
    });

    it("takes a corrected header from the profile when a draft is saved", async () => {
      const s = await ready();
      const id = await make(s);
      must(await upsertProfile(handle.db, s.ownerId, { fullName: "Ana P. Putri" }));
      expect(code(await freeze(s, id))).toBe("validation");
      must(await save(s, id, await unchanged(s, id)));
      expect((await doc(s, id)).header.fullName).toBe("Ana P. Putri");
      must(await freeze(s, id));
    });

    it("blocks update, delete and truncate of a frozen letter in the database", async () => {
      const s = await ready();
      const id = await make(s);
      must(await freeze(s, id));
      expect(code(await save(s, id, await unchanged(s, id)))).toBe("conflict");
      const where = eq(coverLetters.id, id);
      expect(
        await dbError(handle.db.update(coverLetters).set({ version: 9 }).where(where)),
      ).toContain("frozen");
      expect(await dbError(handle.db.delete(coverLetters).where(where))).toContain("frozen");
      expect(await dbError(handle.db.execute(sql`truncate table cover_letters`))).toContain(
        "cannot be truncated",
      );
    });

    it("numbers versions per job and keeps owners apart", async () => {
      const s = await ready();
      const first = await make(s);
      await world.rest();
      const second = must(
        await generateLetter(handle.db, world.fake(), s.ownerId, {
          jobId: s.jobId,
          key: world.key(),
        }),
      ).id;
      const list = await listLetters(handle.db, s.ownerId, s.jobId);
      expect(list.map((l) => [l.row.id, l.row.version])).toEqual([
        [second, 2],
        [first, 1],
      ]);

      const other = await world.scene();
      expect(await getLetter(handle.db, other.ownerId, first)).toBeNull();
      expect(await listLetters(handle.db, other.ownerId, s.jobId)).toEqual([]);
      expect(
        code(
          await generateLetter(handle.db, world.fake(), other.ownerId, {
            jobId: s.jobId,
            key: world.key(),
          }),
        ),
      ).toBe("not_found");
      expect(code(await freezeLetter(handle.db, other.ownerId, first, [], "x".repeat(64)))).toBe(
        "not_found",
      );
    });

    it("does not show the model a figure the profile has since corrected", async () => {
      const s = await world.scene();
      const edit = (text: string) =>
        updateItem(handle.db, s.ownerId, s.itemId, {
          kind: "experience",
          title: "Frontend Engineer",
          org: "Acme",
          startDate: "2021-03",
          isCurrent: true,
          bullets: [{ id: bulletId, text }],
        });
      const bank = await getBank(handle.db, s.ownerId);
      const bulletId = bank.items.find((i) => i.id === s.itemId)?.bullets[0]?.id ?? "";
      must(await edit("Built a design system used by 30 screens."));
      const tailored = {
        ...FAKE_FIXTURES.tailor,
        items: [
          {
            item: "i1",
            bullets: [{ text: "Built a design system for 30 screens.", sources: ["i1.b1"] }],
          },
        ],
      };
      const resumeId = must(
        await tailorResume(handle.db, world.scripted(tailored).client, s.ownerId, {
          jobId: s.jobId,
          key: world.key(),
        }),
      ).id;
      const version = await getVersion(handle.db, s.ownerId, resumeId);
      if (!version?.doc) throw new Error("no document");
      must(await freezeVersion(handle.db, s.ownerId, resumeId, [], revisionOf(version.doc)));
      must(await edit("Built a design system used by 35 screens."));
      await world.rest();

      const { client, seen } = world.scripted(FAKE_FIXTURES.cover_letter);
      await generateLetter(handle.db, client, s.ownerId, { jobId: s.jobId, key: world.key() });
      expect(seen[0]?.input).not.toContain("30 screens");
    });

    it("leaves bank entries added later out of an older frozen resume's letter", async () => {
      const s = await ready();
      must(
        await createItem(handle.db, s.ownerId, {
          kind: "project",
          title: "Newer side project",
          bullets: [{ text: "Wrote a parser." }],
        }),
      );
      const { client, seen } = world.scripted(FAKE_FIXTURES.cover_letter);
      await make(s, client);
      expect(seen[0]?.input).not.toContain("Newer side project");
    });
  });
}
