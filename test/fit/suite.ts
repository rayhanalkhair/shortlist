import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GROQ_LIMITS } from "../../src/config/ai.ts";
import { assessFit, getLatestFit } from "../../src/features/fit/service.ts";
import { parseJob } from "../../src/features/jobs/service.ts";
import { addSkills, createItem, updateItem } from "../../src/features/profile/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { buildClient, createAiClient } from "../../src/lib/ai/client.ts";
import type { ProviderAdapter, ProviderRequest } from "../../src/lib/ai/types.ts";
import {
  aiCalls,
  fitAssessments,
  jobs,
  profileItems,
  skills,
  user,
} from "../../src/lib/db/schema/index.ts";
import type { Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}
const code = <T>(r: Result<T>) => (r.ok ? null : r.error.code);

const POST = "Frontend Engineer at Acme. We need React. GraphQL is a plus. Build the web app well.";

/** Fit service (task 3.6) against the fake provider or a scripted one. */
export function defineFitSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`fit service (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;

    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });
    afterEach(async () => {
      await handle.db.delete(fitAssessments);
      await handle.db.delete(jobs);
      await handle.db.delete(profileItems);
      await handle.db.delete(skills);
      await handle.db.delete(aiCalls);
    });

    const fake = () => createAiClient({ db: handle.db, provider: "fake" });
    const scripted = (answer: unknown) => {
      const seen: ProviderRequest[] = [];
      const adapter: ProviderAdapter = {
        name: "fake",
        complete: (r) => {
          seen.push(r);
          return Promise.resolve({
            content: JSON.stringify(answer),
            finishReason: "stop",
            usage: { inputTokens: 500, outputTokens: 200, totalTokens: 700 },
          });
        },
      };
      return { client: buildClient(adapter, handle.db), seen };
    };
    const newOwner = async () => {
      n += 1;
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `fit${String(n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };
    const experience = (title: string, startDate = "2022-01") => ({
      kind: "experience" as const,
      title,
      org: "Acme",
      startDate,
      isCurrent: true,
      bullets: [{ text: "Built the web app in React." }],
    });
    const ready = async () => {
      const owner = await newOwner();
      const { jobId } = must(
        await parseJob(handle.db, fake(), owner, { text: POST, sourceUrl: null }),
      );
      const item = must(await createItem(handle.db, owner, experience("Engineer")));
      return { owner, jobId, item };
    };
    const answer = (over: Record<string, unknown>) => ({ ...FAKE_FIXTURES.fit, ...over });

    it("stores the assessment with aliases mapped back to bank ids", async () => {
      const { owner, jobId, item } = await ready();
      must(await assessFit(handle.db, fake(), owner, jobId));
      const latest = await getLatestFit(handle.db, owner, jobId);
      expect(latest?.stale).toBe(false);
      expect(latest?.fit.score).toBe(78);
      expect(latest?.fit.requirements[0]?.evidence).toEqual([
        `${item.id}/${item.bullets[0]?.id ?? ""}`,
      ]);
      expect(latest?.fit.relevantItemIds).toEqual([item.id]);
      expect(latest?.fit.aiCallId).not.toBeNull();
    });

    it("clamps the score into 0..100", async () => {
      const { owner, jobId } = await ready();
      for (const [given, kept] of [
        [150, 100],
        [-5, 0],
      ] as const) {
        must(await assessFit(handle.db, scripted(answer({ score: given })).client, owner, jobId));
        expect((await getLatestFit(handle.db, owner, jobId))?.fit.score).toBe(kept);
      }
    });

    it("refuses an alias it never showed, in evidence or relevant items, and stores nothing", async () => {
      const { owner, jobId } = await ready();
      const requirement = { text: "x", kind: "must", status: "met", note: null };
      for (const over of [
        { requirements: [{ ...requirement, evidence: ["i9"] }] },
        { requirements: [{ ...requirement, evidence: ["i1.b7"] }] },
        { relevantItems: ["i9"] },
      ]) {
        const res = await assessFit(handle.db, scripted(answer(over)).client, owner, jobId);
        expect(code(res)).toBe("schema");
      }
      expect(await getLatestFit(handle.db, owner, jobId)).toBeNull();
    });

    it("accepts a listed skill cited by name, and keeps no other name as evidence", async () => {
      const { owner, jobId } = await ready();
      must(await addSkills(handle.db, owner, [{ name: "React" }]));
      const requirement = { text: "React", kind: "must", status: "met", note: null };
      const cite = (name: string) =>
        scripted(answer({ requirements: [{ ...requirement, evidence: [name] }] })).client;
      // A label the model made up ("Kubernetes", "Skills") is dropped, never stored as evidence.
      must(await assessFit(handle.db, cite("Kubernetes"), owner, jobId));
      expect((await getLatestFit(handle.db, owner, jobId))?.fit.requirements[0]?.evidence).toEqual(
        [],
      );
      must(await assessFit(handle.db, cite(" react "), owner, jobId));
      const latest = await getLatestFit(handle.db, owner, jobId);
      expect(latest?.fit.requirements[0]?.evidence).toEqual(["skill:React"]);
    });

    it("sends at most sixteen requirements, must-haves first", async () => {
      const { owner, jobId } = await ready();
      const list = (prefix: string) =>
        Array.from({ length: 12 }, (_, i) => ({ text: `${prefix}${String(i)}`, skill: null }));
      await handle.db
        .update(jobs)
        .set({ mustHaves: list("must-"), niceToHaves: list("nice-") })
        .where(eq(jobs.id, jobId));
      const { client, seen } = scripted(answer({}));
      must(await assessFit(handle.db, client, owner, jobId));
      expect(seen[0]?.input).toContain("must-11");
      expect(seen[0]?.input).toContain("nice-3");
      expect(seen[0]?.input).not.toContain("nice-4");
    });

    it("goes stale after a bank edit, and a new check is fresh", async () => {
      const { owner, jobId, item } = await ready();
      must(await assessFit(handle.db, fake(), owner, jobId));
      must(await addSkills(handle.db, owner, [{ name: "Go" }]));
      expect((await getLatestFit(handle.db, owner, jobId))?.stale).toBe(true);
      must(await assessFit(handle.db, fake(), owner, jobId));
      expect((await getLatestFit(handle.db, owner, jobId))?.stale).toBe(false);
      must(
        await updateItem(handle.db, owner, item.id, {
          ...experience("Senior Engineer"),
          bullets: item.bullets,
        }),
      );
      expect((await getLatestFit(handle.db, owner, jobId))?.stale).toBe(true);
    });

    it("keeps a fifteen-item bank inside the request budget, with no uuid in the prompt", async () => {
      const { owner, jobId } = await ready();
      for (let i = 0; i < 14; i += 1) {
        must(
          await createItem(handle.db, owner, {
            ...experience(`Role ${String(i)} ${"t".repeat(120)}`, "2010-01"),
            bullets: Array.from({ length: 6 }, () => ({ text: "w".repeat(500) })),
          }),
        );
      }
      const { client, seen } = scripted(answer({ requirements: [], relevantItems: ["i1"] }));
      must(await assessFit(handle.db, client, owner, jobId));
      const [call] = await handle.db.select().from(aiCalls).where(eq(aiCalls.feature, "fit"));
      expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
      expect(seen[0]?.input).toContain("i15:");
      expect(seen[0]?.input).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    });

    it("refuses an empty bank and another owner's job without an AI call", async () => {
      const { jobId } = await ready();
      const other = await newOwner();
      const { client, seen } = scripted(answer({}));
      expect(code(await assessFit(handle.db, client, other, jobId))).toBe("not_found");
      const { jobId: theirs } = must(
        await parseJob(handle.db, fake(), other, { text: POST, sourceUrl: null }),
      );
      expect(code(await assessFit(handle.db, client, other, theirs))).toBe("validation");
      expect(seen).toHaveLength(0);
    });
  });
}
