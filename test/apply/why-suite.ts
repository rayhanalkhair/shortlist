import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getWhyAnswers,
  saveWhyAnswer,
  writeWhyAnswers,
} from "../../src/features/apply/why/service.ts";
import { getJob } from "../../src/features/jobs/service.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

const answer = (company: string, role: string, sources: string[] = []) => ({
  whyCompany: { text: company, sources: [] },
  whyRole: { text: role, sources },
});

/** "Why this company" and "why this role" (S20), against the fake and scripted providers. */
export function defineWhySuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`why answers (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;
    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, `why-${label}-`);
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const read = async (s: { ownerId: string; jobId: string }) => {
      const job = await getJob(handle.db, s.ownerId, s.jobId);
      if (!job) throw new Error("no job");
      return getWhyAnswers(handle.db, s.ownerId, job);
    };
    const write = (
      s: { ownerId: string; jobId: string },
      ai = world.fake(),
      replaceEdited = false,
    ) => writeWhyAnswers(handle.db, ai, s.ownerId, { jobId: s.jobId, replaceEdited });

    it("drafts both answers and sends no contact details", async () => {
      const s = await world.scene();
      const { client, seen } = world.scripted(
        answer("Your post asks for React.", "I built a design system in React.", ["i1.b1"]),
      );
      must(await write(s, client));
      expect((await read(s)).map((a) => [a.key, a.source])).toEqual([
        ["why_company", "ai"],
        ["why_role", "ai"],
      ]);
      expect(seen[0]?.input).not.toContain("ana.private@example.test");
      expect(seen[0]?.input).not.toContain("+62 812");
    });

    it("works with the fake provider's fixture", async () => {
      const s = await world.scene();
      must(await write(s));
      expect((await read(s)).map((a) => a.verdict)).toEqual([
        { errors: [], warnings: [] },
        { errors: [], warnings: [] },
      ]);
    });

    it.each([
      ["an invented figure", answer("Your post asks for React.", "I have 9 years of React.")],
      ["an unknown source", answer("Your post asks for React.", "I like React.", ["i9"])],
      ["an empty answer", answer(" ", "I like React.")],
    ])("saves nothing for %s", async (_name, scripted) => {
      const s = await world.scene();
      expect(code(await write(s, world.scripted(scripted).client))).toBe("schema");
      expect(await read(s)).toEqual([]);
    });

    it("keeps an edited answer until told to replace it", async () => {
      const s = await world.scene();
      must(await write(s));
      const [first] = await read(s);
      if (!first) throw new Error("no answer");
      const edit = { id: first.id, text: "I like the work.", previous: first.text };
      must(await saveWhyAnswer(handle.db, s.ownerId, edit));
      await world.rest();
      expect(code(await write(s))).toBe("conflict");
      expect((await read(s))[0]).toMatchObject({ text: "I like the work.", source: "edited" });
      must(await write(s, world.fake(), true));
      expect((await read(s))[0]?.source).toBe("ai");
    });

    it("refuses an edit with an invented figure, a stale edit and another owner", async () => {
      const s = await world.scene();
      must(await write(s));
      const [first] = await read(s);
      if (!first) throw new Error("no answer");
      const save = (owner: string, text: string, previous = first.text) =>
        saveWhyAnswer(handle.db, owner, { id: first.id, text, previous });
      expect(code(await save(s.ownerId, "I have 12 years of React."))).toBe("validation");
      expect(code(await save(s.ownerId, "Fine.", "something else"))).toBe("conflict");
      const other = await world.scene();
      expect(code(await save(other.ownerId, "Fine."))).toBe("not_found");
      expect(code(await write({ ownerId: other.ownerId, jobId: s.jobId }))).toBe("not_found");
      expect((await read(s))[0]?.text).toBe(first.text);
    });
  });
}
