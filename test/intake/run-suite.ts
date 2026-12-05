import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MailSource } from "../../src/features/intake/email/gmail.ts";
import { pruneLeads } from "../../src/features/intake/prune.ts";
import { runIntake, STALE_RUN_MS, type RunDeps } from "../../src/features/intake/run.ts";
import { jobLeads, jobRuns, watchCompanies } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must } from "../support/world.ts";

const DAY = 86_400_000;

const remoteOk = (id: string) => ({
  id,
  position: `Engineer ${id}`,
  url: `https://remoteok.com/remote-jobs/${id}`,
  description: "Build things.",
});

/** Answers by host, and notes every address asked for. */
function feeds(over: Record<string, () => Response> = {}) {
  const asked: string[] = [];
  const defaults: Record<string, () => Response> = {
    "himalayas.app": () => Response.json({ jobs: [] }),
    "remoteok.com": () => Response.json([remoteOk("1"), remoteOk("2"), remoteOk("1")]),
    "jobicy.com": () => Response.json({ jobs: [] }),
    "boards-api.greenhouse.io": () => Response.json({ jobs: [] }),
    "api.lever.co": () => Response.json([]),
  };
  const fetcher: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url.hostname + url.pathname);
    const reply = over[url.hostname] ?? defaults[url.hostname];
    return Promise.resolve(reply ? reply() : new Response(null, { status: 404 }));
  };
  return { fetcher, asked };
}

export function defineRunSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`intake run (${label})`, () => {
    let handle: TestDbHandle;
    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });
    const world = createWorld(() => handle.db, `run-${label.replace(/\W/g, "")}-`);
    const owner = async () => {
      const { ownerId } = await world.scene();
      await world.rest();
      return ownerId;
    };
    const deps = (over: Partial<RunDeps> = {}): RunDeps => ({
      ai: world.fake(),
      mail: null,
      fetcher: feeds().fetcher,
      sleep: () => Promise.resolve(),
      ...over,
    });
    const leadsOf = (ownerId: string) =>
      handle.db.select().from(jobLeads).where(eq(jobLeads.ownerId, ownerId));
    const runsOf = (ownerId: string) =>
      handle.db.select().from(jobRuns).where(eq(jobRuns.ownerId, ownerId));

    it("stores feed leads once, ranks them, and a second run adds nothing", async () => {
      const ownerId = await owner();
      const first = must(await runIntake(handle.db, ownerId, deps()));
      expect(first).toMatchObject({ status: "done", added: 2, ranked: 2, failed: [] });
      await world.rest();
      const later = deps({ now: () => Date.now() + 2 * 3_600_000 });
      expect(must(await runIntake(handle.db, ownerId, later))).toMatchObject({ added: 0 });
      expect(await leadsOf(ownerId)).toHaveLength(2);
      expect((await runsOf(ownerId)).map((r) => r.status)).toEqual(["done", "done"]);
    });

    it("lets only one of two runs started together go ahead", async () => {
      const ownerId = await owner();
      const both = await Promise.all([
        runIntake(handle.db, ownerId, deps()),
        runIntake(handle.db, ownerId, deps()),
      ]);
      expect(both.filter((r) => r.ok)).toHaveLength(1);
      expect(both.map(code).filter(Boolean)).toEqual(["conflict"]);
      expect(await runsOf(ownerId)).toHaveLength(1);
    });

    it("takes over a dead run only once it is stale, and goes on from its cursor", async () => {
      const ownerId = await owner();
      const started = new Date(Date.now() - 60_000);
      const [dead] = await handle.db
        .insert(jobRuns)
        .values({
          ownerId,
          kind: "intake",
          startedAt: started,
          cursor: {
            done: ["himalayas", "remoteok"],
            fetched: { himalayas: started.getTime(), remoteok: started.getTime() },
          },
        })
        .returning({ id: jobRuns.id });
      expect(code(await runIntake(handle.db, ownerId, deps()))).toBe("conflict");

      const { fetcher, asked } = feeds();
      const now = () => started.getTime() + STALE_RUN_MS + 1000;
      must(await runIntake(handle.db, ownerId, deps({ fetcher, now })));
      expect(asked).toEqual(["jobicy.com/api/jobs"]);
      expect(await runsOf(ownerId)).toEqual([
        expect.objectContaining({ id: dead?.id, status: "done" }),
      ]);
    });

    it("stops at the time budget, and the next run starts with what was left", async () => {
      const ownerId = await owner();
      let clock = Date.now();
      const { fetcher, asked } = feeds();
      const slow: typeof fetch = (input, init) => {
        clock += 25_000;
        return fetcher(input, init);
      };
      const first = must(
        await runIntake(handle.db, ownerId, deps({ fetcher: slow, now: () => clock })),
      );
      expect(first).toMatchObject({ status: "partial", stopped: true, ranked: 0 });
      expect(asked).toEqual(["himalayas.app/jobs/api", "remoteok.com/api"]);

      asked.length = 0;
      await world.rest();
      const next = must(await runIntake(handle.db, ownerId, deps({ fetcher, now: () => clock })));
      expect(next).toMatchObject({ status: "done", stopped: false });
      expect(asked).toEqual(["jobicy.com/api/jobs"]);
    });

    it("asks every source the next day when only the AI work was left out", async () => {
      const ownerId = await owner();
      let clock = Date.now();
      const slowMail: MailSource = {
        list: () => {
          clock += 31_000;
          return Promise.resolve([]);
        },
        get: () => Promise.reject(new Error("none")),
      };
      const now = () => clock;
      const first = must(await runIntake(handle.db, ownerId, deps({ now })));
      expect(first.stopped).toBe(false);
      for (let day = 1; day <= 2; day += 1) {
        clock += DAY;
        await world.rest();
        const { fetcher, asked } = feeds();
        const result = must(
          await runIntake(handle.db, ownerId, deps({ now, fetcher, mail: slowMail })),
        );
        expect(result.stopped).toBe(true);
        expect(asked).toHaveLength(3);
      }
    });

    it("forgets what a long-dead run had done, so the day's sources are asked", async () => {
      const ownerId = await owner();
      await handle.db.insert(jobRuns).values({
        ownerId,
        kind: "intake",
        startedAt: new Date(Date.now() - DAY),
        cursor: { done: ["himalayas", "remoteok"] },
      });
      const { fetcher, asked } = feeds();
      must(await runIntake(handle.db, ownerId, deps({ fetcher })));
      expect(asked).toHaveLength(3);
    });

    it("ends the run in time when the AI does not answer", async () => {
      const ownerId = await owner();
      const budgets: number[] = [];
      const result = must(
        await runIntake(
          handle.db,
          ownerId,
          deps({
            ai: { generate: () => new Promise<never>(() => undefined) },
            deadline: (ms) => {
              budgets.push(ms);
              return { reached: Promise.resolve(), cancel: () => undefined };
            },
          }),
        ),
      );
      expect(result).toMatchObject({ status: "partial", stopped: true });
      expect(Math.max(...budgets)).toBeLessThanOrEqual(50_000);
      expect((await runsOf(ownerId))[0]).toMatchObject({ status: "partial" });
    });

    it("goes on past a failing source, says which, and asks no source twice within an hour", async () => {
      const ownerId = await owner();
      await handle.db.insert(watchCompanies).values([
        { ownerId, name: "Acme", ats: "greenhouse", boardToken: "acme" },
        { ownerId, name: "Gone", ats: "lever", boardToken: "gone" },
        { ownerId, name: "Off", ats: "lever", boardToken: "off", active: false },
      ]);
      const { fetcher, asked } = feeds({
        "himalayas.app": () => new Response(null, { status: 500 }),
      });
      const result = must(await runIntake(handle.db, ownerId, deps({ fetcher })));
      expect(result).toMatchObject({ status: "partial", added: 2, failed: ["Himalayas"] });
      expect(asked).toContain("api.lever.co/v0/postings/gone");
      expect(asked.join()).not.toContain("/off");

      asked.length = 0;
      await world.rest();
      const again = must(await runIntake(handle.db, ownerId, deps({ fetcher })));
      expect(asked).toEqual([]);
      expect(again.skipped).toBe(5);
    });

    it("waits a second between two Lever boards", async () => {
      const ownerId = await owner();
      await handle.db.insert(watchCompanies).values([
        { ownerId, name: "One", ats: "lever", boardToken: "one" },
        { ownerId, name: "Two", ats: "lever", boardToken: "two" },
      ]);
      const waits: number[] = [];
      const clock = Date.now();
      must(
        await runIntake(
          handle.db,
          ownerId,
          deps({
            now: () => clock,
            sleep: (ms) => {
              waits.push(ms);
              return Promise.resolve();
            },
          }),
        ),
      );
      expect(waits).toEqual([1000]);
    });

    it("reads waiting mail, and an unreadable mailbox does not stop the feeds", async () => {
      const ownerId = await owner();
      const broken: MailSource = {
        list: () => Promise.reject(new Error("boom")),
        get: () => Promise.reject(new Error("boom")),
      };
      const result = must(await runIntake(handle.db, ownerId, deps({ mail: broken })));
      expect(result).toMatchObject({ status: "partial", added: 2, failed: ["Mail"] });
    });

    it("prunes by age, keeps what is still listed, and keeps a saved lead without its text", async () => {
      const { ownerId, jobId } = await world.scene();
      await world.rest();
      const ago = (days: number) => new Date(Date.now() - days * DAY);
      const rows = [
        { externalId: "dismissed-old", status: "dismissed" as const, age: 31, seen: 31 },
        { externalId: "dismissed-young", status: "dismissed" as const, age: 29, seen: 29 },
        { externalId: "dismissed-listed", status: "dismissed" as const, age: 90, seen: 1 },
        { externalId: "new-old", status: "new" as const, age: 61, seen: 61 },
        { externalId: "new-young", status: "new" as const, age: 59, seen: 59 },
        { externalId: "new-listed", status: "new" as const, age: 90, seen: 1 },
        { externalId: "saved", status: "promoted" as const, age: 200, seen: 200 },
      ];
      await handle.db.insert(jobLeads).values(
        rows.map((row) => ({
          ownerId,
          source: "remoteok" as const,
          externalId: row.externalId,
          url: "https://remoteok.com/x",
          title: "T",
          description: "text",
          status: row.status,
          createdAt: ago(row.age),
          lastSeenAt: ago(row.seen),
          ...(row.status === "promoted" && { jobId }),
        })),
      );
      await handle.db.insert(jobLeads).values({
        ownerId,
        source: "jobicy",
        externalId: "expired",
        url: "https://jobicy.com/x",
        title: "T",
        expiresAt: ago(1),
      });
      expect(await pruneLeads(handle.db, ownerId, new Date())).toBe(3);
      const left = await leadsOf(ownerId);
      expect(Object.fromEntries(left.map((l) => [l.externalId, l.description]))).toEqual({
        "dismissed-young": "text",
        "dismissed-listed": null,
        "new-young": "text",
        "new-listed": "text",
        saved: null,
      });
    });

    it("does not give a saved lead its text back, or revive a dismissed one", async () => {
      const { ownerId, jobId } = await world.scene();
      await world.rest();
      must(await runIntake(handle.db, ownerId, deps()));
      const mine = (id: string) => and(eq(jobLeads.ownerId, ownerId), eq(jobLeads.externalId, id));
      await handle.db
        .update(jobLeads)
        .set({ status: "promoted", jobId, description: null })
        .where(mine("1"));
      await handle.db.update(jobLeads).set({ status: "dismissed" }).where(mine("2"));
      await world.rest();
      must(await runIntake(handle.db, ownerId, deps({ now: () => Date.now() + 2 * 3_600_000 })));
      const left = await leadsOf(ownerId);
      expect(left.find((l) => l.externalId === "1")).toMatchObject({
        status: "promoted",
        description: null,
      });
      expect(left.find((l) => l.externalId === "2")).toMatchObject({ status: "dismissed" });
    });

    it("takes at most 200 from one source, the ones the preferences keep first", async () => {
      const ownerId = await owner();
      const many = Array.from({ length: 230 }, (_, i) => remoteOk(String(i)));
      many.push({ ...remoteOk("last"), position: "Wanted" });
      const { fetcher } = feeds({ "remoteok.com": () => Response.json(many) });
      const result = must(await runIntake(handle.db, ownerId, deps({ fetcher })));
      expect(result).toMatchObject({ added: 200, dropped: 31 });
    });
  });
}
