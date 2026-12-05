import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listLeads, promoteLead } from "../../src/features/intake/leads/service.ts";
import { savePrefs } from "../../src/features/intake/prefs/service.ts";
import { triageLeads } from "../../src/features/intake/triage/service.ts";
import {
  addCompany,
  listCompanies,
  removeCompany,
  setCompanyActive,
  WATCH_MAX,
} from "../../src/features/intake/watchlist/service.ts";
import { jobLeads, jobs, watchCompanies } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must } from "../support/world.ts";

export function defineWatchlistSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`watchlist and feed leads (${label})`, () => {
    let handle: TestDbHandle;
    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });
    const world = createWorld(() => handle.db, `watch-${label.replace(/\W/g, "")}-`);

    it("adds from a careers address once, and only the owner can change it", async () => {
      const { ownerId } = await world.scene();
      const other = (await world.scene()).ownerId;
      const url = "https://jobs.lever.co/acme-labs";
      const { id } = must(await addCompany(handle.db, ownerId, { url, name: "" }));
      expect(code(await addCompany(handle.db, ownerId, { url, name: "Again" }))).toBe("conflict");
      expect(await listCompanies(handle.db, ownerId)).toEqual([
        expect.objectContaining({ name: "Acme Labs", ats: "lever", boardToken: "acme-labs" }),
      ]);
      expect(code(await setCompanyActive(handle.db, other, id, false))).toBe("not_found");
      expect(code(await removeCompany(handle.db, other, id))).toBe("not_found");
      must(await setCompanyActive(handle.db, ownerId, id, false));
      expect((await listCompanies(handle.db, ownerId))[0]).toMatchObject({ active: false });
      must(await removeCompany(handle.db, ownerId, id));
      expect(await listCompanies(handle.db, ownerId)).toEqual([]);
    });

    it("refuses an address it does not know and more companies than the limit", async () => {
      const { ownerId } = await world.scene();
      const add = (url: string) => addCompany(handle.db, ownerId, { url, name: "" });
      expect(code(await add("https://careers.example.test/acme"))).toBe("validation");
      await handle.db.insert(watchCompanies).values(
        Array.from({ length: WATCH_MAX }, (_, i) => ({
          ownerId,
          name: `C${String(i)}`,
          ats: "ashby" as const,
          boardToken: `c${String(i)}`,
        })),
      );
      expect(code(await add("https://jobs.ashbyhq.com/one-more"))).toBe("validation");
    });

    it("finds a lead the preferences keep behind hundreds they skip", async () => {
      const { ownerId } = await world.scene();
      await world.rest();
      await savePrefs(handle.db, ownerId, {
        targetTitles: [],
        locations: ["Jakarta"],
        remoteOk: false,
        minSalary: null,
        minSalaryCurrency: null,
        excludeKeywords: [],
      });
      const row = (i: number, location: string) => ({
        ownerId,
        source: "remoteok" as const,
        externalId: `deep-${String(i)}`,
        url: "https://remoteok.com/x",
        title: "Engineer",
        location,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
      });
      await handle.db
        .insert(jobLeads)
        .values([row(0, "Jakarta"), ...Array.from({ length: 520 }, (_, i) => row(i + 1, "Oslo"))]);
      expect((await listLeads(handle.db, ownerId)).unranked).toBe(1);
      expect(must(await triageLeads(handle.db, world.fake(), ownerId))).toMatchObject({
        scored: 1,
      });
    });

    it("saves a feed lead as a job from the text the feed gave", async () => {
      const { ownerId } = await world.scene();
      await world.rest();
      const description =
        "You will build the web app in React and TypeScript, and keep it fast and accessible.";
      const [lead] = await handle.db
        .insert(jobLeads)
        .values({
          ownerId,
          source: "remoteok",
          externalId: "feed-1",
          url: "https://remoteok.com/remote-jobs/1",
          title: "Frontend Engineer",
          company: "Sample Labs",
          location: "Remote",
          description,
        })
        .returning({ id: jobLeads.id });
      expect((await listLeads(handle.db, ownerId)).rows[0]).toMatchObject({ hasText: true });
      const saved = must(await promoteLead(handle.db, world.fake(), ownerId, lead?.id ?? "", ""));
      const [job] = await handle.db.select().from(jobs).where(eq(jobs.id, saved.jobId));
      expect(job?.rawText).toContain("Frontend Engineer at Sample Labs");
      expect(job?.rawText).toContain(description);
      expect(job?.sourceUrl).toBe("https://remoteok.com/remote-jobs/1");
    });
  });
}
