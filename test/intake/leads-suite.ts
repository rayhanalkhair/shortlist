import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { matchKey } from "../../src/features/intake/leads/match.ts";
import {
  listLeads,
  listMail,
  promoteLead,
  retryMail,
  saveJobAndLink,
  setLeadStatus,
} from "../../src/features/intake/leads/service.ts";
import { ingestEmail } from "../../src/features/intake/email/ingest.ts";
import { savePrefs } from "../../src/features/intake/prefs/service.ts";
import { aiCalls, inboundEmails, jobLeads, jobs } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must } from "../support/world.ts";
import { mail } from "./ingest-suite.ts";

const POST = (tag: string) =>
  `Frontend Engineer at Acme, ${tag}. We need React and care about quality. Build and maintain the web app.`;

export function defineLeadSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`leads inbox (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;
    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });
    const world = createWorld(() => handle.db, `leads-${label.replace(/\W/g, "")}-`);

    const add = async (ownerId: string, url: string, over: Record<string, unknown> = {}) => {
      n += 1;
      const [row] = await handle.db
        .insert(jobLeads)
        .values({
          ownerId,
          source: "email_linkedin",
          externalId: `l${String(n)}`,
          url,
          title: `Lead ${String(n)}`,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)),
          ...over,
        })
        .returning({ id: jobLeads.id });
      if (!row) throw new Error("no lead");
      return row.id;
    };
    const lead = async (id: string) =>
      (await handle.db.select().from(jobLeads).where(eq(jobLeads.id, id)))[0];
    const owner = async () => {
      const { ownerId } = await world.scene();
      await world.rest();
      return ownerId;
    };

    it("lists best score first, unranked last, and says what the preferences skip", async () => {
      const ownerId = await owner();
      await savePrefs(handle.db, ownerId, {
        targetTitles: [],
        locations: [],
        remoteOk: false,
        minSalary: null,
        minSalaryCurrency: null,
        excludeKeywords: ["PHP"],
      });
      const low = await add(ownerId, "https://jobs.example.test/a", { triageScore: 20 });
      const none = await add(ownerId, "https://jobs.example.test/b", { title: "PHP Developer" });
      const high = await add(ownerId, "https://jobs.example.test/c", { triageScore: 90 });
      await add(ownerId, "https://jobs.example.test/d", { status: "dismissed" });
      const page = await listLeads(handle.db, ownerId);
      expect(page.rows.map((r) => r.id)).toEqual([high, low, none]);
      expect(page.rows[2]).toMatchObject({
        host: "jobs.example.test",
        excluded: { keyword: "PHP" },
      });
      expect(page.counts).toEqual({ new: 3, dismissed: 1, promoted: 0 });
      expect(page.unranked).toBe(0);
    });

    it("dismisses and restores only the owner's own, unsaved lead", async () => {
      const ownerId = await owner();
      const other = await owner();
      const id = await add(ownerId, "https://jobs.example.test/e");
      expect(code(await setLeadStatus(handle.db, other, id, "dismissed"))).toBe("not_found");
      must(await setLeadStatus(handle.db, ownerId, id, "dismissed"));
      expect(await lead(id)).toMatchObject({ status: "dismissed" });
      must(await setLeadStatus(handle.db, ownerId, id, "new"));
      await handle.db.update(jobLeads).set({ status: "promoted" }).where(eq(jobLeads.id, id));
      expect(code(await setLeadStatus(handle.db, ownerId, id, "dismissed"))).toBe("not_found");
    });

    it("links the matching lead when its job is saved, and only that one", async () => {
      const ownerId = await owner();
      const other = await owner();
      const emailed = await add(
        ownerId,
        "https://www.linkedin.com/comm/jobs/view/4001?trackingId=abc&refId=z",
      );
      const unrelated = await add(ownerId, "https://www.linkedin.com/jobs/view/4002");
      const theirs = await add(other, "https://www.linkedin.com/jobs/view/4001");
      const saved = must(
        await saveJobAndLink(handle.db, world.fake(), ownerId, {
          text: POST("link"),
          sourceUrl: "https://www.linkedin.com/jobs/view/frontend-engineer-4001/?utm_source=x",
        }),
      );
      expect(await lead(emailed)).toMatchObject({ status: "promoted", jobId: saved.jobId });
      expect(await lead(unrelated)).toMatchObject({ status: "new", jobId: null });
      expect(await lead(theirs)).toMatchObject({ status: "new", jobId: null });
    });

    it("saves an unconfirmed capture without taking over a lead", async () => {
      const ownerId = await owner();
      const url = "https://www.linkedin.com/jobs/view/5001";
      const id = await add(ownerId, url);
      must(
        await saveJobAndLink(
          handle.db,
          world.fake(),
          ownerId,
          { text: POST("forged"), sourceUrl: url },
          { link: false },
        ),
      );
      expect(await lead(id)).toMatchObject({ status: "new", jobId: null });
    });

    it("says what a long mail gave before the limit stopped it", async () => {
      const ownerId = await owner();
      const html = Array.from(
        { length: 20 },
        (_, i) =>
          `<p><a href="https://jobs.example.test/long${String(i)}">Job ${String(i)}</a></p>`,
      ).join("");
      await ingestEmail(handle.db, ownerId, mail({ messageId: "long", text: null, html }));
      const id = (await listMail(handle.db, ownerId)).waiting[0]?.id ?? "";
      // The first chunk fills the background minute, so the second is deferred.
      const { client } = world.scripted({
        leads: [{ link: "l1", title: "Job", company: null, location: null }],
      });
      const full: typeof client = {
        ...client,
        generate: async (request) => {
          const result = await client.generate(request);
          await handle.db.update(aiCalls).set({ totalTokens: 3000 });
          return result;
        },
      };
      const result = await retryMail(handle.db, full, ownerId, id);
      expect(code(result)).toBe("limit");
      expect(!result.ok && result.error.message).toMatch(/Part of this mail was read/);
      expect((await listMail(handle.db, ownerId)).waiting[0]).toMatchObject({ partly: true });
      await world.rest();
    });

    it("counts all the mail set aside, not only what is shown", async () => {
      const ownerId = await owner();
      for (let i = 0; i < 12; i += 1) {
        await ingestEmail(
          handle.db,
          ownerId,
          mail({ messageId: `s${String(i)}`, senderVerified: false }),
        );
      }
      const listed = await listMail(handle.db, ownerId);
      expect(listed.ignored).toHaveLength(10);
      expect(listed.ignoredTotal).toBe(12);
    });

    it("ranks again after the preferences change", async () => {
      const ownerId = await owner();
      const id = await add(ownerId, "https://jobs.example.test/re", {
        triageScore: 90,
        triageReason: "Old.",
      });
      const prefs = {
        targetTitles: [],
        locations: [],
        remoteOk: false,
        minSalary: null,
        minSalaryCurrency: null,
        excludeKeywords: [],
      };
      await savePrefs(handle.db, ownerId, prefs);
      expect(await lead(id)).toMatchObject({ triageScore: 90 });
      await savePrefs(handle.db, ownerId, { ...prefs, excludeKeywords: ["Lead"] });
      expect(await lead(id)).toMatchObject({ triageScore: null, triageReason: null });
    });

    it("promotes an email lead with pasted text, keeping the lead's address", async () => {
      const ownerId = await owner();
      const url = "https://jobs.example.test/p?id=9";
      const id = await add(ownerId, url);
      const saved = must(await promoteLead(handle.db, world.fake(), ownerId, id, POST("promote")));
      const [job] = await handle.db.select().from(jobs).where(eq(jobs.id, saved.jobId));
      expect(job?.sourceUrl).toBe(url);
      expect(await lead(id)).toMatchObject({ status: "promoted", jobId: saved.jobId });
      expect(code(await promoteLead(handle.db, world.fake(), ownerId, id, POST("again")))).toBe(
        "not_found",
      );
    });

    it("leaves the lead untouched when the job cannot be saved", async () => {
      const ownerId = await owner();
      const id = await add(ownerId, "https://jobs.example.test/q");
      expect(code(await promoteLead(handle.db, world.fake(), ownerId, id, "short"))).toBe(
        "validation",
      );
      expect(await lead(id)).toMatchObject({ status: "new", jobId: null });
    });

    it("reads a mail again after three failed tries", async () => {
      const ownerId = await owner();
      await ingestEmail(handle.db, ownerId, mail({ messageId: "r1", subject: "Stuck" }));
      await ingestEmail(
        handle.db,
        ownerId,
        mail({ messageId: "r2", senderVerified: false, subject: "Spam" }),
      );
      await handle.db
        .update(inboundEmails)
        .set({ status: "failed", attempts: 3 })
        .where(eq(inboundEmails.messageId, "r1"));
      const before = await listMail(handle.db, ownerId);
      expect(before.waiting).toMatchObject([{ subject: "Stuck", status: "failed" }]);
      expect(before.ignored).toMatchObject([{ subject: "Spam" }]);
      const id = before.waiting[0]?.id ?? "";
      expect(must(await retryMail(handle.db, world.fake(), ownerId, id))).toEqual({ added: 1 });
      expect((await listMail(handle.db, ownerId)).waiting).toEqual([]);
      expect((await listLeads(handle.db, ownerId)).counts.new).toBe(1);
      expect(code(await retryMail(handle.db, world.fake(), ownerId, id))).toBe("not_found");
    });
  });

  describe(`lead matching (${label})`, () => {
    it("treats the ways LinkedIn writes one posting as the same", () => {
      const key = matchKey("https://www.linkedin.com/jobs/view/4001");
      expect(matchKey("https://linkedin.com/comm/jobs/view/4001/?trk=a")).toBe(key);
      expect(matchKey("https://id.linkedin.com/jobs/view/react-dev-at-acme-4001")).toBe(key);
      expect(matchKey("https://www.linkedin.com/jobs/search/?currentJobId=4001")).toBe(key);
      expect(matchKey("https://www.linkedin.com/jobs/view/40010")).not.toBe(key);
      expect(matchKey("https://evil-linkedin.com/jobs/view/4001")).not.toBe(key);
    });

    it("elsewhere ignores tracking parameters and a trailing slash only", () => {
      const key = matchKey("https://jobs.example.test/1?id=2");
      expect(matchKey("https://jobs.example.test/1/?utm_source=a&id=2#top")).toBe(key);
      expect(matchKey("https://jobs.example.test/1?id=3")).not.toBe(key);
      expect(matchKey("not a url")).toBeNull();
      expect(matchKey("javascript:alert(1)")).toBeNull();
    });
  });
}
