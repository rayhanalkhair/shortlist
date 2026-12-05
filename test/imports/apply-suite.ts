import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { applyImport, discardImport } from "../../src/features/imports/apply.ts";
import type { ImportParse } from "../../src/features/imports/schema.ts";
import {
  addSkills,
  createItem,
  getBank,
  upsertProfile,
} from "../../src/features/profile/service.ts";
import { resumeImports, user } from "../../src/lib/db/schema/index.ts";
import type { Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}
const code = <T>(r: Result<T>) => (r.ok ? null : r.error.code);

const parsed: ImportParse = {
  header: {
    fullName: "Ana Putri",
    headline: "Frontend Engineer",
    email: "ana@example.test",
    phone: null,
    location: "Jakarta",
    links: [{ label: "Site", url: "https://ana.test" }],
  },
  summary: "Builds design systems.",
  items: [
    {
      kind: "experience",
      title: "Frontend Engineer",
      org: "Acme",
      location: null,
      startDate: "2021-03",
      endDate: null,
      isCurrent: true,
      bullets: ["Built a design system.", "Moved checkout to server components."],
    },
    {
      kind: "education",
      title: "BSc Informatics",
      org: "ITB",
      location: null,
      startDate: "2015-08",
      endDate: "2019-05",
      isCurrent: false,
      bullets: [],
    },
  ],
  skills: [
    { name: "TypeScript", category: "Languages" },
    { name: "React", category: null },
  ],
};

/** Import apply and discard (task 2.6). Shared by PGlite and real Postgres. */
export function defineImportApplySuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`import apply and discard (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;

    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });
    afterEach(async () => {
      await handle.db.execute(sql`drop trigger if exists fail_skills on skills`);
    });

    const newOwner = async () => {
      n += 1;
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `apply${String(n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };
    const newImport = async (ownerId: string, data: unknown = parsed) => {
      const [row] = await handle.db
        .insert(resumeImports)
        .values({ ownerId, source: "text", rawText: "resume text", status: "parsed", parsed: data })
        .returning({ id: resumeImports.id });
      if (!row) throw new Error("no import");
      return row.id;
    };
    const importRow = async (id: string) =>
      (await handle.db.select().from(resumeImports).where(eq(resumeImports.id, id)))[0];

    it("writes the details, entries and skills, then clears the text and the parse", async () => {
      const owner = await newOwner();
      const id = await newImport(owner);
      const result = must(await applyImport(handle.db, owner, id));
      expect(result).toEqual({ entries: 2, skills: 2 });

      const bank = await getBank(handle.db, owner);
      expect(bank.profile?.fullName).toBe("Ana Putri");
      expect(bank.profile?.summary).toBe("Builds design systems.");
      expect(bank.items.map((i) => i.title)).toEqual(["Frontend Engineer", "BSc Informatics"]);
      const job = bank.items[0];
      expect(job?.startDate).toBe("2021-03-01");
      expect(job?.bullets.map((b) => b.text)).toEqual([
        "Built a design system.",
        "Moved checkout to server components.",
      ]);
      expect(new Set(job?.bullets.map((b) => b.id)).size).toBe(2);
      expect(bank.skills.map((s) => s.name).sort()).toEqual(["React", "TypeScript"]);

      const row = await importRow(id);
      expect(row?.status).toBe("applied");
      expect(row?.rawText).toBeNull();
      expect(row?.parsed).toBeNull();
      expect(row?.resolvedAt).not.toBeNull();
    });

    it("keeps existing details, fills only blanks, appends entries and merges skills", async () => {
      const owner = await newOwner();
      must(
        await upsertProfile(handle.db, owner, { fullName: "Ana P.", headline: "Staff Engineer" }),
      );
      must(
        await createItem(handle.db, owner, {
          kind: "experience",
          title: "Existing job",
          bullets: [{ text: "mine" }],
        }),
      );
      must(await addSkills(handle.db, owner, [{ name: "typescript", category: null }]));

      must(await applyImport(handle.db, owner, await newImport(owner)));

      const bank = await getBank(handle.db, owner);
      expect(bank.profile?.fullName).toBe("Ana P."); // kept
      expect(bank.profile?.headline).toBe("Staff Engineer"); // kept
      expect(bank.profile?.email).toBe("ana@example.test"); // blank, filled
      expect(bank.profile?.links).toEqual([{ label: "Site", url: "https://ana.test" }]);
      const experience = bank.items.filter((i) => i.kind === "experience");
      expect(experience.map((i) => [i.title, i.sortOrder])).toEqual([
        ["Existing job", 0],
        ["Frontend Engineer", 1],
      ]);
      expect(bank.skills.map((s) => s.name).sort()).toEqual(["React", "typescript"]);
    });

    it("writes nothing at all when any step fails", async () => {
      const owner = await newOwner();
      const id = await newImport(owner);
      await handle.db.execute(
        sql`create or replace function raise_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$`,
      );
      await handle.db.execute(
        sql`create trigger fail_skills before insert on skills for each row execute function raise_boom()`,
      );

      await expect(applyImport(handle.db, owner, id)).rejects.toThrow();

      const bank = await getBank(handle.db, owner);
      expect(bank.profile).toBeNull();
      expect(bank.items).toEqual([]);
      expect(bank.skills).toEqual([]);
      const row = await importRow(id);
      expect(row?.status).toBe("parsed");
      expect(row?.rawText).toBe("resume text");
    });

    it("applies an import only once", async () => {
      const owner = await newOwner();
      const id = await newImport(owner);
      must(await applyImport(handle.db, owner, id));
      expect(code(await applyImport(handle.db, owner, id))).toBe("not_found");
      expect((await getBank(handle.db, owner)).items).toHaveLength(2);
    });

    // Only real Postgres runs these two transactions side by side; PGlite serialises them.
    it("applies once when two applies race", async () => {
      const owner = await newOwner();
      const id = await newImport(owner);
      const results = await Promise.all([
        applyImport(handle.db, owner, id),
        applyImport(handle.db, owner, id),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect((await getBank(handle.db, owner)).items).toHaveLength(2);
    });

    it("refuses another owner's import, for apply and discard", async () => {
      const a = await newOwner();
      const b = await newOwner();
      const id = await newImport(a);
      expect(code(await applyImport(handle.db, b, id))).toBe("not_found");
      expect(code(await discardImport(handle.db, b, id))).toBe("not_found");
      expect((await importRow(id))?.status).toBe("parsed");
      expect((await getBank(handle.db, b)).items).toEqual([]);
    });

    it("refuses a stored parse that is not in the expected shape", async () => {
      const owner = await newOwner();
      const id = await newImport(owner, { nope: true });
      expect(code(await applyImport(handle.db, owner, id))).toBe("schema");
      expect((await getBank(handle.db, owner)).profile).toBeNull();
    });

    it("discard clears the text and the parse and writes nothing to the bank", async () => {
      const owner = await newOwner();
      const id = await newImport(owner);
      must(await discardImport(handle.db, owner, id));
      const row = await importRow(id);
      expect(row?.status).toBe("discarded");
      expect(row?.rawText).toBeNull();
      expect(row?.parsed).toBeNull();
      expect((await getBank(handle.db, owner)).items).toEqual([]);
      expect(code(await applyImport(handle.db, owner, id))).toBe("not_found");
    });
  });
}
