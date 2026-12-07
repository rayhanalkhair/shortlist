import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GROQ_LIMITS } from "../../src/config/ai.ts";
import { assessFit } from "../../src/features/fit/service.ts";
import { parseJob } from "../../src/features/jobs/service.ts";
import {
  addSkills,
  createItem,
  getBank,
  updateItem,
  upsertProfile,
} from "../../src/features/profile/service.ts";
import type { ResumeEdit } from "../../src/features/resumes/schema.ts";
import {
  cloneVersion,
  freezeVersion,
  getVersion,
  listVersions,
  revisionOf,
  saveDraft,
  tailorResume,
} from "../../src/features/resumes/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { buildClient, createAiClient } from "../../src/lib/ai/client.ts";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderRequest,
} from "../../src/lib/ai/types.ts";
import { aiCalls, resumeVersions, user } from "../../src/lib/db/schema/index.ts";
import type { Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}
const code = <T>(r: Result<T>) => (r.ok ? null : r.error.code);

const KEY = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BULLET = "Built a design system in React and TypeScript.";

/** Tailor and versions (tasks 4.1, 4.3). Shared by PGlite and real Postgres. */
export function defineResumeSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`resume service (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;
    let keys = 0;

    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const fake = () => createAiClient({ db: handle.db, provider: "fake" });
    const scripted = (answer: unknown) => {
      const seen: ProviderRequest[] = [];
      const adapter: ProviderAdapter = {
        name: "fake",
        complete: (r) => {
          seen.push(r);
          if (answer instanceof Error) return Promise.reject(answer);
          return Promise.resolve({
            content: JSON.stringify(answer),
            finishReason: "stop",
            usage: { inputTokens: 500, outputTokens: 200, totalTokens: 700 },
          });
        },
      };
      return { client: buildClient(adapter, handle.db), seen };
    };
    const answer = (over: Record<string, unknown> = {}) => ({ ...FAKE_FIXTURES.tailor, ...over });
    const bulletAnswer = (text: string, sources = ["i1.b1"]) =>
      answer({ items: [{ item: "i1", bullets: [{ text, sources }] }] });

    /** An owner with a name, one job, one experience entry and one education entry. */
    async function scene() {
      n += 1;
      // Each scene starts with an empty quota window.
      await handle.db.update(aiCalls).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) });
      const [owner] = await handle.db
        .insert(user)
        .values({ name: "T", email: `resume${String(n)}@example.test` })
        .returning({ id: user.id });
      if (!owner) throw new Error("no owner");
      const ownerId = owner.id;
      must(await upsertProfile(handle.db, ownerId, { fullName: "Ana Putri" }));
      const item = must(
        await createItem(handle.db, ownerId, {
          kind: "experience",
          title: "Frontend Engineer",
          org: "Acme",
          startDate: "2021-03",
          isCurrent: true,
          bullets: [{ text: BULLET }],
        }),
      );
      must(
        await createItem(handle.db, ownerId, {
          kind: "education",
          title: "BSc Informatics",
          org: "State University",
          startDate: "2016-08",
          endDate: "2020-07",
        }),
      );
      must(await addSkills(handle.db, ownerId, [{ name: "TypeScript" }, { name: "React" }]));
      const job = must(
        await parseJob(handle.db, fake(), ownerId, {
          text: `Frontend Engineer at Acme ${String(n)}. We need React. GraphQL is a plus. Build and maintain the web app with care.`,
          sourceUrl: null,
        }),
      );
      keys += 1;
      return { ownerId, jobId: job.jobId, itemId: item.id, key: KEY(keys) };
    }
    type Scene = Awaited<ReturnType<typeof scene>>;
    const make = async (s: Scene, ai = fake()) =>
      must(await tailorResume(handle.db, ai, s.ownerId, { jobId: s.jobId, key: s.key })).id;
    const doc = async (s: Scene, id: string) => {
      const version = await getVersion(handle.db, s.ownerId, id);
      if (!version?.doc) throw new Error("no document");
      return version.doc;
    };
    const rows = (s: Scene) =>
      handle.db.select().from(resumeVersions).where(eq(resumeVersions.ownerId, s.ownerId));
    const tailorCalls = async (s: Scene) =>
      (await handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, s.ownerId))).filter(
        (c) => c.feature === "tailor",
      );
    /** The edit a client would send to keep a draft as it is. */
    const unchanged = async (s: Scene, id: string): Promise<ResumeEdit> => {
      const d = await doc(s, id);
      return {
        summary: d.summary,
        skills: d.skills,
        items: d.sections.flatMap((section) =>
          section.items.map((i) => ({
            sourceItemId: i.sourceItemId,
            bullets: i.bullets.map((b, index) => ({ index, text: b.text })),
          })),
        ),
      };
    };
    const revision = async (s: Scene, id: string) => revisionOf(await doc(s, id));
    const save = async (s: Scene, id: string, edit: ResumeEdit) =>
      saveDraft(handle.db, s.ownerId, id, edit, await revision(s, id));
    const freeze = async (s: Scene, id: string, seen: string[] = []) =>
      freezeVersion(handle.db, s.ownerId, id, seen, await revision(s, id));
    const withBullet = (edit: ResumeEdit, text: string): ResumeEdit => ({
      ...edit,
      items: edit.items.map((item, i) =>
        i === 0 ? { ...item, bullets: [{ index: 0, text }] } : item,
      ),
    });

    describe("tailoring", () => {
      it("builds a draft from the answer and a snapshot of the bank", async () => {
        const s = await scene();
        const id = await make(s);
        const d = await doc(s, id);
        expect(d.header.fullName).toBe("Ana Putri");
        expect(d.sections.map((x) => x.kind)).toEqual(["experience", "education"]);
        expect(d.sections[0]?.items[0]).toMatchObject({
          sourceItemId: s.itemId,
          title: "Frontend Engineer",
          org: "Acme",
        });
        expect(d.sections[0]?.items[0]?.bullets[0]?.sourceBulletIds).toHaveLength(1);
        const [row] = await rows(s);
        expect(row).toMatchObject({ version: 1, status: "draft", warnings: [] });
        expect(row?.aiCallId).toBe((await tailorCalls(s))[0]?.id);
      });

      it("makes one row and one AI call for the same key", async () => {
        const s = await scene();
        const first = await make(s);
        const again = must(
          await tailorResume(handle.db, fake(), s.ownerId, { jobId: s.jobId, key: s.key }),
        );
        expect(again).toEqual({ id: first, existing: true });
        expect(await rows(s)).toHaveLength(1);
        expect(await tailorCalls(s)).toHaveLength(1);
      });

      it("makes one row and one AI call when the same key arrives twice at once", async () => {
        const s = await scene();
        const run = () =>
          tailorResume(handle.db, fake(), s.ownerId, { jobId: s.jobId, key: s.key });
        const results = await Promise.all([run(), run()]);
        expect(new Set(results.map((r) => must(r).id)).size).toBe(1);
        expect(await rows(s)).toHaveLength(1);
        expect(await tailorCalls(s)).toHaveLength(1);
      });

      it("keeps the saved content when the bank changes later", async () => {
        const s = await scene();
        const id = await make(s);
        const before = await doc(s, id);
        must(
          await updateItem(handle.db, s.ownerId, s.itemId, {
            kind: "experience",
            title: "Staff Engineer",
            bullets: [{ text: "Something else." }],
          }),
        );
        expect(await doc(s, id)).toEqual(before);
      });

      it.each([
        ["a skill the bank does not have", answer({ skills: ["Kubernetes"] })],
        ["a number nobody wrote", bulletAnswer("Cut load time by 40%.")],
        ["an alias that was never shown", bulletAnswer(BULLET, ["i9.b1"])],
        ["a bullet with no source", bulletAnswer(BULLET, [])],
      ])("saves nothing for %s", async (_, bad) => {
        const s = await scene();
        const result = await tailorResume(handle.db, scripted(bad).client, s.ownerId, {
          jobId: s.jobId,
          key: s.key,
        });
        expect(code(result)).toBe("schema");
        expect(await rows(s)).toHaveLength(0);
        // The key is free again, so the same button can retry.
        await make(s);
      });

      it("saves nothing when the AI is unavailable", async () => {
        const s = await scene();
        const down = scripted(new ProviderError("upstream", "x", "down"));
        const result = await tailorResume(handle.db, down.client, s.ownerId, {
          jobId: s.jobId,
          key: s.key,
        });
        expect(code(result)).toBe("upstream");
        expect(await rows(s)).toHaveLength(0);
      });

      it("keeps a warning for a term the bank never mentions", async () => {
        const s = await scene();
        const id = await make(
          s,
          scripted(bulletAnswer("Built a design system for Google.")).client,
        );
        expect((await getVersion(handle.db, s.ownerId, id))?.row.warnings).toEqual(["Google"]);
      });

      it("stays inside the request budget with a very large bank, relevant entries first", async () => {
        const s = await scene();
        for (let i = 0; i < 20; i += 1) {
          must(
            await createItem(handle.db, s.ownerId, {
              kind: "project",
              title: `Project ${String(i)}`,
              startDate: "2024-01",
              bullets: Array.from({ length: 12 }, () => ({
                text: "Did careful work. ".repeat(20),
              })),
            }),
          );
        }
        // The fake fit answer rates "i1" (the newest entry) most relevant.
        must(await assessFit(handle.db, fake(), s.ownerId, s.jobId));
        const spy = scripted(answer({ items: [] }));
        await make(s, spy.client);
        const sent = spy.seen[0];
        expect(sent?.input).toContain("i1: experience | Frontend Engineer | Acme");
        expect(sent?.input).toContain("Known gaps, not to be claimed:\n- GraphQL");
        const [call] = await tailorCalls(s);
        expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
      });

      it("refuses another owner's job and a profile without a name", async () => {
        const s = await scene();
        const other = await scene();
        const result = await tailorResume(handle.db, fake(), other.ownerId, {
          jobId: s.jobId,
          key: other.key,
        });
        expect(code(result)).toBe("not_found");
        await handle.db.execute(sql`delete from profile where owner_id = ${s.ownerId}`);
        const nameless = await tailorResume(handle.db, fake(), s.ownerId, {
          jobId: s.jobId,
          key: s.key,
        });
        expect(code(nameless)).toBe("validation");
      });
    });

    describe("versions", () => {
      it("re-checks an edit and saves nothing that the bank cannot back", async () => {
        const s = await scene();
        const id = await make(s);
        const edit = await unchanged(s, id);
        for (const bad of [
          withBullet(edit, "Cut load time by 40%."),
          { ...edit, skills: ["Kubernetes"] },
          { ...edit, summary: "Has 9 years of experience." },
        ]) {
          expect(code(await save(s, id, bad))).toBe("validation");
        }
        expect((await doc(s, id)).skills).toEqual(["TypeScript", "React"]);

        const saved = must(await save(s, id, withBullet(edit, "Built it for Google.")));
        expect(saved.warnings).toEqual(["Google"]);
        const after = await doc(s, id);
        expect(after.sections[0]?.items[0]?.bullets[0]?.text).toBe("Built it for Google.");
        expect(after.sections[0]?.items[0]?.title).toBe("Frontend Engineer");
      });

      it("refuses an edit that points at bullets or entries the draft does not have", async () => {
        const s = await scene();
        const id = await make(s);
        const edit = await unchanged(s, id);
        const bad: ResumeEdit[] = [
          { ...edit, items: [{ sourceItemId: KEY(999), bullets: [] }] },
          { ...edit, items: [{ sourceItemId: s.itemId, bullets: [{ index: 7, text: "x" }] }] },
          {
            ...edit,
            items: [
              {
                sourceItemId: s.itemId,
                bullets: [
                  { index: 0, text: "x" },
                  { index: 0, text: "y" },
                ],
              },
            ],
          },
        ];
        for (const e of bad) {
          expect(code(await save(s, id, e))).toBe("validation");
        }
      });

      it("freezes only with every warning acknowledged, then refuses all changes", async () => {
        const s = await scene();
        const id = await make(
          s,
          scripted(bulletAnswer("Built a design system for Google.")).client,
        );
        expect(code(await freeze(s, id, []))).toBe("validation");
        expect((await getVersion(handle.db, s.ownerId, id))?.row.status).toBe("draft");

        must(await freeze(s, id, ["Google"]));
        const frozen = await getVersion(handle.db, s.ownerId, id);
        expect(frozen?.row.status).toBe("frozen");
        expect(frozen?.row.frozenAt).toBeInstanceOf(Date);
        const edit = await unchanged(s, id);
        expect(code(await save(s, id, edit))).toBe("conflict");
        expect(code(await freeze(s, id, ["Google"]))).toBe("conflict");
      });

      it("checks the bank again at freeze time", async () => {
        const s = await scene();
        const id = await make(s);
        must(
          await updateItem(handle.db, s.ownerId, s.itemId, {
            kind: "experience",
            title: "Frontend Engineer",
            bullets: [{ text: "Rewritten." }],
          }),
        );
        expect(code(await freeze(s, id, []))).toBe("validation");
      });

      it("clones a frozen version into the next draft", async () => {
        const s = await scene();
        const id = await make(s);
        expect(code(await cloneVersion(handle.db, s.ownerId, id))).toBe("conflict");
        must(await freeze(s, id, []));
        const next = must(await cloneVersion(handle.db, s.ownerId, id));
        const list = await listVersions(handle.db, s.ownerId, s.jobId);
        expect(list.map((v) => [v.row.version, v.row.status])).toEqual([
          [2, "draft"],
          [1, "frozen"],
        ]);
        expect(list[0]?.row).toMatchObject({ id: next.id, parentId: id });
        expect(await doc(s, next.id)).toEqual(await doc(s, id));
      });

      it("clones an unbacked version into a draft that cannot be frozen until fixed", async () => {
        const s = await scene();
        const id = await make(s);
        must(await freeze(s, id));
        must(
          await updateItem(handle.db, s.ownerId, s.itemId, {
            kind: "experience",
            title: "Frontend Engineer",
            org: "Acme",
            startDate: "2021-03",
            isCurrent: true,
            bullets: [{ text: "Rewritten." }],
          }),
        );
        const copy = must(await cloneVersion(handle.db, s.ownerId, id));
        expect(code(await freeze(s, copy.id))).toBe("validation");
        const edit = await unchanged(s, copy.id);
        must(
          await save(s, copy.id, {
            ...edit,
            items: edit.items.map((i) => ({ ...i, bullets: [] })),
          }),
        );
        must(await freeze(s, copy.id));
      });

      it("takes corrected titles from the bank on save, and refuses to freeze stale ones", async () => {
        const s = await scene();
        const id = await make(s);
        const bulletId = (await getBank(handle.db, s.ownerId)).items.find((i) => i.id === s.itemId)
          ?.bullets[0]?.id;
        must(
          await updateItem(handle.db, s.ownerId, s.itemId, {
            kind: "experience",
            title: "Intern",
            org: "Acme",
            startDate: "2021-03",
            isCurrent: true,
            bullets: [{ id: bulletId, text: BULLET }],
          }),
        );
        expect(code(await freeze(s, id))).toBe("validation");
        expect((await doc(s, id)).sections[0]?.items[0]?.title).toBe("Frontend Engineer");
        const edit = await unchanged(s, id);
        must(await save(s, id, { ...edit, skills: ["typescript"] }));
        const after = await doc(s, id);
        expect(after.sections[0]?.items[0]?.title).toBe("Intern");
        expect(after.skills).toEqual(["TypeScript"]);
        // The bank no longer says "Frontend", so the summary's use of it needs a confirmation.
        must(await freeze(s, id, ["Frontend"]));

        must(
          await updateItem(handle.db, s.ownerId, s.itemId, {
            kind: "experience",
            title: "Apprentice",
            org: "Acme",
            startDate: "2021-03",
            isCurrent: true,
            bullets: [{ id: bulletId, text: BULLET }],
          }),
        );
        const copy = must(await cloneVersion(handle.db, s.ownerId, id));
        expect((await doc(s, copy.id)).sections[0]?.items[0]?.title).toBe("Apprentice");
        expect((await doc(s, id)).sections[0]?.items[0]?.title).toBe("Intern");
      });

      it("refuses to save or freeze over content the caller has not seen", async () => {
        const s = await scene();
        const id = await make(s);
        const seen = await revision(s, id);
        const edit = await unchanged(s, id);
        must(await save(s, id, withBullet(edit, "Built it for Google.")));
        expect(code(await saveDraft(handle.db, s.ownerId, id, edit, seen))).toBe("conflict");
        expect(code(await freezeVersion(handle.db, s.ownerId, id, ["Google"], seen))).toBe(
          "conflict",
        );
        expect((await getVersion(handle.db, s.ownerId, id))?.row.status).toBe("draft");
      });

      it("gives concurrent clones distinct numbers or one conflict", async () => {
        const s = await scene();
        const id = await make(s);
        must(await freeze(s, id, []));
        const results = await Promise.all([
          cloneVersion(handle.db, s.ownerId, id),
          cloneVersion(handle.db, s.ownerId, id),
        ]);
        const versions = (await rows(s)).map((r) => r.version);
        expect(new Set(versions).size).toBe(versions.length);
        for (const r of results) if (!r.ok) expect(r.error.code).toBe("conflict");
        // Whether the two overlap depends on timing: both may win with distinct numbers (checked
        // above), or one loses with a conflict. At least one must succeed.
        expect(results.some((r) => r.ok)).toBe(true);
      });

      it("keeps another owner out of every operation", async () => {
        const s = await scene();
        const id = await make(s);
        const intruder = await scene();
        const edit = await unchanged(s, id);
        const seen = await revision(s, id);
        expect(await getVersion(handle.db, intruder.ownerId, id)).toBeNull();
        expect(code(await saveDraft(handle.db, intruder.ownerId, id, edit, seen))).toBe(
          "not_found",
        );
        expect(code(await freezeVersion(handle.db, intruder.ownerId, id, [], seen))).toBe(
          "not_found",
        );
        must(await freeze(s, id));
        expect(code(await cloneVersion(handle.db, intruder.ownerId, id))).toBe("not_found");
        expect((await getBank(handle.db, intruder.ownerId)).items).toHaveLength(2);
      });
    });
  });
}
