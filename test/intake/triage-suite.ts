import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { savePrefs } from "../../src/features/intake/prefs/service.ts";
import { excludedBy } from "../../src/features/intake/triage/prefilter.ts";
import {
  buildTriageInput,
  TRIAGE_BATCH,
  TRIAGE_SYSTEM_PROMPT,
} from "../../src/features/intake/triage/prompt.ts";
import { TriageResult } from "../../src/features/intake/triage/schema.ts";
import { triageLeads } from "../../src/features/intake/triage/service.ts";
import { AI_FEATURES, BACKGROUND_LIMITS } from "../../src/config/ai.ts";
import { addSkills } from "../../src/features/profile/service.ts";
import { estimateTokens } from "../../src/lib/ai/estimate.ts";
import { toGroqSchema } from "../../src/lib/ai/json-schema.ts";
import { jobLeads } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { createWorld } from "../support/world.ts";

const PREFS = {
  targetTitles: ["Frontend Engineer"],
  locations: ["Jakarta"],
  remoteOk: true,
  minSalary: null,
  minSalaryCurrency: null,
  excludeKeywords: ["PHP", "intern"],
};

export function defineTriageSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`lead triage (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;
    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });
    const world = createWorld(() => handle.db, `triage-${label.replace(/\W/g, "")}-`);

    const add = async (ownerId: string, title: string, over: Record<string, unknown> = {}) => {
      n += 1;
      const [row] = await handle.db
        .insert(jobLeads)
        .values({
          ownerId,
          source: "email_linkedin",
          externalId: `t${String(n)}`,
          url: `https://jobs.example.test/${String(n)}`,
          title,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)),
          ...over,
        })
        .returning({ id: jobLeads.id });
      if (!row) throw new Error("no lead");
      return row.id;
    };
    const rows = (ownerId: string) =>
      handle.db
        .select()
        .from(jobLeads)
        .where(eq(jobLeads.ownerId, ownerId))
        .orderBy(asc(jobLeads.createdAt));

    const owner = async () => {
      const { ownerId } = await world.scene();
      await savePrefs(handle.db, ownerId, PREFS);
      await world.rest();
      return ownerId;
    };

    it("never sends an excluded lead to the AI, and leaves it unscored", async () => {
      const ownerId = await owner();
      await add(ownerId, "PHP Developer");
      await add(ownerId, "Engineer", { location: "Surabaya" });
      await add(ownerId, "Frontend Engineer", { location: "Jakarta Selatan" });
      const { client, seen } = world.scripted({
        results: [{ lead: "j1", score: 70, reason: "Close to your title." }],
      });
      expect(await triageLeads(handle.db, client, ownerId)).toEqual({
        ok: true,
        data: { scored: 1, waiting: 0 },
      });
      expect(seen[0]?.input).toContain("Frontend Engineer");
      expect(seen[0]?.input).not.toContain("PHP Developer");
      expect(seen[0]?.input).not.toContain("Surabaya");
      expect((await rows(ownerId)).map((r) => r.triageScore)).toEqual([null, null, 70]);
    });

    it("makes no call when nothing is left to rank", async () => {
      const ownerId = await owner();
      await add(ownerId, "PHP Developer");
      await add(ownerId, "Old one", { status: "dismissed" });
      const { client, seen } = world.scripted({ results: [] });
      expect(await triageLeads(handle.db, client, ownerId)).toEqual({
        ok: true,
        data: { scored: 0, waiting: 0 },
      });
      expect(seen).toHaveLength(0);
    });

    it("clamps scores, cuts reasons and ignores aliases it never showed", async () => {
      const ownerId = await owner();
      const first = await add(ownerId, "Frontend Engineer");
      const second = await add(ownerId, "React Engineer");
      // Newest first: j1 is the second lead.
      const { client } = world.scripted({
        results: [
          { lead: "j1", score: 140, reason: "r".repeat(300) },
          { lead: "[j2]", score: -5, reason: "  No  match.  " },
          { lead: "j9", score: 50, reason: "Invented." },
        ],
      });
      await triageLeads(handle.db, client, ownerId);
      const byId = new Map((await rows(ownerId)).map((r) => [r.id, r]));
      expect(byId.get(second)).toMatchObject({ triageScore: 100 });
      expect(byId.get(second)?.triageReason).toHaveLength(140);
      expect(byId.get(first)).toMatchObject({ triageScore: 0, triageReason: "No match." });
    });

    it("takes one batch a call and says how many wait", async () => {
      const ownerId = await owner();
      for (let i = 0; i < TRIAGE_BATCH + 3; i += 1) await add(ownerId, `Engineer ${String(i)}`);
      const result = await triageLeads(handle.db, world.fake(), ownerId);
      expect(result).toEqual({ ok: true, data: { scored: TRIAGE_BATCH, waiting: 3 } });
    });

    it("scores nothing when the call fails", async () => {
      const ownerId = await owner();
      await add(ownerId, "Frontend Engineer");
      const { client } = world.scripted(new Error("boom"));
      await expect(triageLeads(handle.db, client, ownerId)).rejects.toThrow("boom");
      expect((await rows(ownerId))[0]?.triageScore).toBeNull();
    });

    it("shows the model the profile skills", async () => {
      const ownerId = await owner();
      await addSkills(handle.db, ownerId, [{ name: "Svelte" }]);
      await add(ownerId, "Frontend Engineer");
      const { client, seen } = world.scripted({ results: [] });
      await triageLeads(handle.db, client, ownerId);
      expect(seen[0]?.input).toContain("Svelte");
    });
  });

  describe(`triage pure rules (${label})`, () => {
    const lead = (title: string, location: string | null = null) => ({
      title,
      company: null,
      location,
      snippet: null,
    });

    it("excludes whole words only, and keeps unknown locations", () => {
      expect(excludedBy(lead("Senior PHP developer"), PREFS)).toEqual({ keyword: "PHP" });
      expect(excludedBy(lead("Internal tools engineer"), PREFS)).toBeNull();
      expect(excludedBy(lead("Engineer"), PREFS)).toBeNull();
      expect(excludedBy(lead("Engineer", "Bandung"), PREFS)).toEqual({ location: "Bandung" });
      expect(excludedBy(lead("Engineer", "Remote"), PREFS)).toBeNull();
      expect(excludedBy(lead("Engineer", "Remote"), { ...PREFS, remoteOk: false })).toEqual({
        location: "Remote",
      });
      expect(excludedBy(lead("Engineer", "Bandung"), { ...PREFS, locations: [] })).toBeNull();
    });

    it("keeps a full-size batch within one background request", () => {
      const long = "x".repeat(2000);
      const input = buildTriageInput(
        { ...PREFS, targetTitles: Array<string>(30).fill(long), locations: [long] },
        Array<string>(200).fill(long),
        Array.from({ length: TRIAGE_BATCH }, () => ({
          title: long,
          company: long,
          location: long,
          snippet: long,
        })),
      );
      const estimate = estimateTokens({
        system: TRIAGE_SYSTEM_PROMPT,
        jsonSchema: toGroqSchema(TriageResult),
        input,
        maxOutputTokens: AI_FEATURES.triage.maxOutputTokens,
      });
      expect(estimate).toBeLessThanOrEqual(BACKGROUND_LIMITS.tokensPerMinute);
    });
  });
}
