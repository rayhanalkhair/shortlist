import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AI_FEATURES, GROQ_LIMITS } from "../../src/config/ai.ts";
import { getQuotaUsage } from "../../src/features/quota/service.ts";
import { buildClient } from "../../src/lib/ai/client.ts";
import { reserveWithQuota } from "../../src/lib/ai/quota.ts";
import type { ProviderAdapter } from "../../src/lib/ai/types.ts";
import { FitResult } from "../../src/features/fit/schema.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { aiCalls, user } from "../../src/lib/db/schema/index.ts";
import type { Db } from "../../src/lib/db/types.ts";
import type { TestDbHandle } from "../db/harness.ts";

const L = GROQ_LIMITS;
const SMALL = AI_FEATURES.fit.model; // gpt-oss-20b
const LARGE = AI_FEATURES.tailor.model; // gpt-oss-120b

/**
 * Quota-guard behaviour against a real database. Runs on PGlite always and on real Postgres when
 * TEST_PG_URL is set (only a real server proves the advisory lock under true concurrency).
 */
export function defineQuotaSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`quota guard (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;

    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    // Each test gets its own owner so seeded rows from other tests never interfere... except the
    // guard is org-wide on purpose, so isolation here is by model + a far-apart clock per test.
    const clockFor = () => new Date(Date.UTC(2030, 0, 1 + ++n, 10, 30, 0));

    const newOwner = async (db: Db = handle.db) => {
      const [row] = await db
        .insert(user)
        .values({ name: "T", email: `quota${String(++n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };

    const seed = async (
      ownerId: string,
      now: Date,
      rows: {
        model?: string;
        agoSeconds: number;
        status?: (typeof aiCalls.$inferInsert)["status"];
        tokens?: number | null;
        est?: number;
        feature?: string;
        targetId?: string;
      }[],
      db: Db = handle.db,
    ) => {
      if (rows.length === 0) return;
      await db.insert(aiCalls).values(
        rows.map((r) => ({
          ownerId,
          feature: r.feature ?? "fit",
          targetId: r.targetId ?? null,
          provider: "groq",
          model: r.model ?? SMALL,
          promptVersion: "v1",
          estTokens: r.est ?? 1000,
          totalTokens: r.tokens === undefined ? 1000 : r.tokens,
          status: r.status ?? "ok",
          createdAt: new Date(now.getTime() - r.agoSeconds * 1000),
        })),
      );
    };

    const reserve = (ownerId: string, now: Date, est = 1000, model = SMALL, targetId?: string) =>
      reserveWithQuota(
        handle.db,
        {
          ownerId,
          feature: "fit",
          targetId: targetId ?? crypto.randomUUID(),
          provider: "groq",
          model,
          promptVersion: "v1",
          estTokens: est,
        },
        now,
      );

    describe("rolling minute", () => {
      it("blocks when recent tokens plus the estimate would pass 8,000, and allows right at the limit", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 10, tokens: 6000 }]);
        expect((await reserve(owner, now, 2000)).ok).toBe(true); // 6000 + 2000 = 8000
        const blocked = await reserve(owner, now, 1);
        expect(blocked).toMatchObject({ ok: false, error: { code: "limit" } });
      });

      it("counts pending rows at their estimate", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 5, status: "pending", tokens: null, est: 7500 }]);
        expect(await reserve(owner, now, 600)).toMatchObject({
          ok: false,
          error: { code: "limit" },
        });
      });

      it("uses actual tokens for finished rows, not their estimate", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 5, status: "ok", tokens: 100, est: 7500 }]);
        expect((await reserve(owner, now, 7000)).ok).toBe(true);
      });

      it("ignores rows older than 60 seconds", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 61, tokens: 7900 }]);
        expect((await reserve(owner, now, 5000)).ok).toBe(true);
      });

      it("blocks the 31st request in a minute", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(
          owner,
          now,
          Array.from({ length: L.requestsPerMinute }, (_, i) => ({
            agoSeconds: i + 1,
            tokens: 10,
            est: 10,
          })),
        );
        expect(await reserve(owner, now, 10)).toMatchObject({
          ok: false,
          error: { code: "limit" },
        });
      });

      it("allows the 30th", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(
          owner,
          now,
          Array.from({ length: L.requestsPerMinute - 1 }, (_, i) => ({
            agoSeconds: i + 1,
            tokens: 10,
            est: 10,
          })),
        );
        expect((await reserve(owner, now, 10)).ok).toBe(true);
      });
    });

    describe("background priority (D11)", () => {
      const background = (ownerId: string, now: Date, est: number) =>
        reserveWithQuota(
          handle.db,
          {
            ownerId,
            feature: "lead_extract",
            targetId: crypto.randomUUID(),
            provider: "groq",
            model: SMALL,
            promptVersion: "v1",
            estTokens: est,
          },
          now,
        );

      it("lets an interactive call through while background holds its minute share", async () => {
        const owner = await newOwner();
        const now = clockFor();
        expect((await background(owner, now, 3200)).ok).toBe(true);
        expect(await background(owner, now, 100)).toMatchObject({
          ok: false,
          error: { code: "limit" },
        });
        expect((await reserve(owner, now, 4800)).ok).toBe(true);
      });

      it("defers at the daily share while interactive calls go on", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 3600, tokens: 39_500, feature: "triage" }]);
        await seed(owner, now, [{ agoSeconds: 3600, tokens: 700, feature: "fit" }]);
        const small = (await getQuotaUsage(handle.db, now)).find((u) => u.model === SMALL);
        expect(small).toMatchObject({ tokensToday: 40_200, backgroundTokensToday: 39_500 });
        expect(await background(owner, now, 600)).toMatchObject({
          ok: false,
          error: { code: "limit" },
        });
        expect((await reserve(owner, now, 5000)).ok).toBe(true);
      });

      it("does not count the day's interactive tokens against the background share", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 3600, tokens: 39_500, feature: "fit" }]);
        expect((await background(owner, now, 3000)).ok).toBe(true);
      });

      it("does not count interactive rows as background", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 10, tokens: 4000, feature: "fit" }]);
        expect((await background(owner, now, 3200)).ok).toBe(true);
      });
    });

    describe("UTC day", () => {
      it("blocks when today's tokens plus the estimate would pass 190,000 and tells the reset time", async () => {
        const owner = await newOwner();
        const now = clockFor();
        // spread over the day, outside the minute window
        await seed(owner, now, [{ agoSeconds: 3600, tokens: L.tokensPerDay - 500 }]);
        const result = await reserve(owner, now, 1000);
        expect(result).toMatchObject({ ok: false, error: { code: "limit" } });
        const error = result.ok ? undefined : result.error;
        expect(error?.message).toContain("07:00 WIB");
        const midnight = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
        );
        expect(error?.resetsAt).toBe(midnight.toISOString());
      });

      it("blocks the 951st call of the day", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(
          owner,
          now,
          Array.from({ length: L.requestsPerDay }, (_, i) => ({
            agoSeconds: 120 + i,
            tokens: 1,
            est: 1,
          })),
        );
        expect(await reserve(owner, now, 10)).toMatchObject({
          ok: false,
          error: { code: "limit" },
        });
      });

      it("resets at 00:00 UTC: yesterday's usage does not count today", async () => {
        const owner = await newOwner();
        const base = clockFor();
        const justBeforeMidnight = new Date(
          Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + 1, 0, 0, 0) -
            1000,
        );
        await seed(owner, justBeforeMidnight, [{ agoSeconds: 0, tokens: L.tokensPerDay - 100 }]);
        // one second before midnight: the day is full
        expect((await reserve(owner, justBeforeMidnight, 1000)).ok).toBe(false);
        // at midnight: a new day, an empty counter
        const midnight = new Date(justBeforeMidnight.getTime() + 1000);
        expect((await reserve(owner, midnight, 1000)).ok).toBe(true);
      });
    });

    describe("scope", () => {
      it("counts every owner's calls: the limit belongs to the organisation, not to one user", async () => {
        const a = await newOwner();
        const b = await newOwner();
        const now = clockFor();
        await seed(a, now, [{ agoSeconds: 5, tokens: 7900 }]);
        expect(await reserve(b, now, 500)).toMatchObject({ ok: false, error: { code: "limit" } });
      });

      it("keeps models separate", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ model: SMALL, agoSeconds: 5, tokens: 7900 }]);
        expect((await reserve(owner, now, 5000, LARGE)).ok).toBe(true);
        expect((await reserve(owner, now, 5000, SMALL)).ok).toBe(false);
      });

      it("does not count blocked_quota or rate_limited rows", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [
          { agoSeconds: 5, status: "blocked_quota", tokens: null, est: 7500 },
          { agoSeconds: 6, status: "rate_limited", tokens: null, est: 7500 },
        ]);
        expect((await reserve(owner, now, 7000)).ok).toBe(true);
      });

      it("counts schema_error, truncated and upstream_error rows (they may have used quota)", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [
          { agoSeconds: 5, status: "schema_error", tokens: 2000 },
          { agoSeconds: 6, status: "truncated", tokens: 2000 },
          { agoSeconds: 7, status: "upstream_error", tokens: null, est: 2000 },
        ]);
        expect(await reserve(owner, now, 2500)).toMatchObject({
          ok: false,
          error: { code: "limit" },
        });
        expect((await reserve(owner, now, 2000)).ok).toBe(true);
      });
    });

    describe("request budget", () => {
      it("refuses an over-sized request without writing a pending row", async () => {
        const owner = await newOwner();
        const now = clockFor();
        const result = await reserve(owner, now, L.maxRequestTokens + 1);
        expect(result).toMatchObject({ ok: false, error: { code: "limit" } });
        const rows = await handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, owner));
        expect(rows.filter((r) => r.status === "pending")).toEqual([]);
      });
    });

    describe("the block is recorded", () => {
      it("writes a blocked_quota row (excluded from the counters) when it refuses", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 5, tokens: 7900 }]);
        await reserve(owner, now, 1000);
        const rows = await handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, owner));
        const blocked = rows.filter((r) => r.status === "blocked_quota");
        expect(blocked).toHaveLength(1);
        expect(blocked[0]).toMatchObject({ errorCode: "minute_tokens", estTokens: 1000 });
      });
    });

    describe("claim and reservation", () => {
      it("returns conflict, not limit, for a duplicate pending call on the same target", async () => {
        const owner = await newOwner();
        const now = clockFor();
        const target = crypto.randomUUID();
        expect((await reserve(owner, now, 1000, SMALL, target)).ok).toBe(true);
        expect(await reserve(owner, now, 1000, SMALL, target)).toMatchObject({
          ok: false,
          error: { code: "conflict" },
        });
      });

      it("inserts a pending row that later calls count", async () => {
        const owner = await newOwner();
        const now = clockFor();
        const first = await reserve(owner, now, 7000);
        expect(first.ok).toBe(true);
        expect((await reserve(owner, now, 1500)).ok).toBe(false); // 7000 pending + 1500 > 8000
      });
    });

    describe("parallel calls", () => {
      it("never lets parallel reservations exceed the minute budget", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [{ agoSeconds: 20, tokens: 2000 }]);
        // 6,000 tokens of room, 1,500 each → at most 4 may pass out of 12 in parallel
        const results = await Promise.all(
          Array.from({ length: 12 }, () => reserve(owner, now, 1500)),
        );
        const passed = results.filter((r) => r.ok).length;
        expect(passed).toBe(4);
        const rows = await handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, owner));
        const reserved = rows
          .filter((r) => r.status === "pending")
          .reduce((sum, r) => sum + r.estTokens, 0);
        expect(2000 + reserved).toBeLessThanOrEqual(L.tokensPerMinute);
      });

      it("never lets parallel reservations exceed the per-minute request count", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(
          owner,
          now,
          Array.from({ length: L.requestsPerMinute - 3 }, (_, i) => ({
            agoSeconds: i + 1,
            tokens: 1,
            est: 1,
          })),
        );
        const results = await Promise.all(Array.from({ length: 10 }, () => reserve(owner, now, 1)));
        expect(results.filter((r) => r.ok).length).toBe(3);
      });
    });

    describe("stale pending rows", () => {
      it("reaps a pending row left by a dead call so the same target can be retried", async () => {
        const owner = await newOwner();
        const now = clockFor();
        const target = crypto.randomUUID();
        await seed(owner, now, [
          { agoSeconds: 300, status: "pending", tokens: null, est: 1000, targetId: target },
        ]);
        expect((await reserve(owner, now, 1000, SMALL, target)).ok).toBe(true);
        const rows = await handle.db.select().from(aiCalls).where(eq(aiCalls.targetId, target));
        const old = rows.find((r) => r.estTokens === 1000 && r.status !== "pending");
        expect(old).toMatchObject({ status: "upstream_error", errorCode: "abandoned" });
        expect(rows.filter((r) => r.status === "pending")).toHaveLength(1);
      });

      it("keeps a recent pending row: a live call still blocks a duplicate with conflict", async () => {
        const owner = await newOwner();
        const now = clockFor();
        const target = crypto.randomUUID();
        await seed(owner, now, [
          { agoSeconds: 20, status: "pending", tokens: null, est: 1000, targetId: target },
        ]);
        expect(await reserve(owner, now, 1000, SMALL, target)).toMatchObject({
          ok: false,
          error: { code: "conflict" },
        });
      });

      it("reaps stale pending rows of other targets on the same model", async () => {
        const owner = await newOwner();
        const now = clockFor();
        const other = crypto.randomUUID();
        await seed(owner, now, [
          { agoSeconds: 300, status: "pending", tokens: null, est: 1000, targetId: other },
        ]);
        await reserve(owner, now, 1000);
        const [row] = await handle.db.select().from(aiCalls).where(eq(aiCalls.targetId, other));
        expect(row).toMatchObject({ status: "upstream_error", errorCode: "abandoned" });
      });
    });

    describe("inside createAiClient (no bypass)", () => {
      // Its own database: the guard counts every row for a model, and buildClient uses the real
      // clock, so rows seeded by other tests must not be able to cause (or hide) a block here.
      let own: TestDbHandle;
      beforeAll(async () => {
        own = await setup();
      }, 120_000);
      afterAll(async () => {
        await own.close();
      });

      const adapter = (calls: { n: number }): ProviderAdapter => ({
        name: "fake",
        complete: () => {
          calls.n += 1;
          return Promise.resolve({
            content: JSON.stringify(FAKE_FIXTURES.fit),
            finishReason: "stop",
            usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
          });
        },
      });
      const request = (ownerId: string) => ({
        feature: "fit" as const,
        ownerId,
        targetId: crypto.randomUUID(),
        promptVersion: "v1",
        system: "s",
        input: "i",
        schema: FitResult,
      });

      it("control: with nothing seeded, the same request reaches the provider", async () => {
        const owner = await newOwner(own.db);
        const calls = { n: 0 };
        const result = await buildClient(adapter(calls), own.db).generate(request(owner));
        expect(result.ok).toBe(true);
        expect(calls.n).toBe(1);
      });

      it("does not call the provider when the seeded usage fills the window", async () => {
        const owner = await newOwner(own.db);
        // buildClient uses the real clock, so seed relative to now. Anything this test did not
        // seed was already used up by the control test above (about 20 tokens), well inside 8,000.
        await seed(owner, new Date(), [{ agoSeconds: 5, tokens: L.tokensPerMinute }], own.db);
        const calls = { n: 0 };
        const result = await buildClient(adapter(calls), own.db).generate(request(owner));
        expect(result).toMatchObject({ ok: false, error: { code: "limit" } });
        expect(calls.n).toBe(0);
      });

      it("blocks a request whose estimate is over the budget before any provider call", async () => {
        const owner = await newOwner(own.db);
        const calls = { n: 0 };
        const huge = { ...request(owner), input: "x".repeat(40_000) };
        const result = await buildClient(adapter(calls), own.db).generate(huge);
        expect(result).toMatchObject({ ok: false, error: { code: "limit" } });
        expect(calls.n).toBe(0);
      });
    });

    describe("usage for the header (S8)", () => {
      it("reports today's and the last minute's tokens per model, plus limits and the reset time", async () => {
        const owner = await newOwner();
        const now = clockFor();
        await seed(owner, now, [
          { model: SMALL, agoSeconds: 10, tokens: 500 },
          { model: SMALL, agoSeconds: 3600, tokens: 1500 },
          { model: LARGE, agoSeconds: 20, tokens: 700 },
          { model: SMALL, agoSeconds: 30, status: "blocked_quota", tokens: null, est: 9999 },
        ]);
        const usage = await getQuotaUsage(handle.db, now);
        const small = usage.find((u) => u.model === SMALL);
        const large = usage.find((u) => u.model === LARGE);
        expect(small).toMatchObject({ tokensToday: 2000, callsToday: 2, tokensLastMinute: 500 });
        expect(large).toMatchObject({ tokensToday: 700, callsToday: 1, tokensLastMinute: 700 });
        expect(small?.limits).toEqual({
          tokensPerDay: L.tokensPerDay,
          tokensPerMinute: L.tokensPerMinute,
          backgroundTokensPerDay: 40_000,
        });
        const midnight = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
        );
        expect(small?.resetsAt).toBe(midnight.toISOString());
      });

      it("lists both configured models even when unused", async () => {
        const now = new Date(Date.UTC(2040, 5, 1, 10, 0, 0));
        const usage = await getQuotaUsage(handle.db, now);
        expect(usage.map((u) => u.model).sort()).toEqual([LARGE, SMALL].sort());
        expect(usage.every((u) => u.tokensToday === 0 && u.callsToday === 0)).toBe(true);
      });
    });
  });
}
