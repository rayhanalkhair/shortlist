import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GROQ_LIMITS } from "../../src/config/ai.ts";
import { JOB_AI_MAX_CHARS } from "../../src/features/jobs/prompt.ts";
import { getJob, listJobs, parseJob, setJobStatus } from "../../src/features/jobs/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { buildClient, createAiClient } from "../../src/lib/ai/client.ts";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderRequest,
  type ProviderResponse,
} from "../../src/lib/ai/types.ts";
import { aiCalls, fitAssessments, jobs, user } from "../../src/lib/db/schema/index.ts";
import type { Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}
const code = <T>(r: Result<T>) => (r.ok ? null : r.error.code);

const POST = `Frontend Engineer at Acme, Jakarta, hybrid.
Requirements: React. Nice to have: GraphQL.
Salary: Rp 20.000.000 per month. Contact us on WhatsApp only to apply.`;

const reply = (content: unknown): ProviderResponse => ({
  content: JSON.stringify(content),
  finishReason: "stop",
  usage: { inputTokens: 500, outputTokens: 200, totalTokens: 700 },
});

const parsedJob = (over: Record<string, unknown> = {}) => ({ ...FAKE_FIXTURES.parse_job, ...over });

/** Job parse service and tracker (tasks 3.1, 3.3). Shared by PGlite and real Postgres. */
export function defineJobSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`jobs service (${label})`, () => {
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
      await handle.db.delete(aiCalls);
    });

    const newOwner = async () => {
      n += 1;
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `jobs${String(n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };
    const fake = () => createAiClient({ db: handle.db, provider: "fake" });
    const scripted = (complete: (r: ProviderRequest) => Promise<ProviderResponse>) => {
      const seen: ProviderRequest[] = [];
      const adapter: ProviderAdapter = {
        name: "fake",
        complete: (r) => {
          seen.push(r);
          return complete(r);
        },
      };
      return { client: buildClient(adapter, handle.db), seen };
    };
    const paste = (text = POST) => ({ text, sourceUrl: null });
    const rows = (ownerId: string) =>
      handle.db.select().from(jobs).where(eq(jobs.ownerId, ownerId));

    describe("parsing", () => {
      it("saves a structured job and stays inside the request budget at the longest input", async () => {
        const owner = await newOwner();
        const long = `${POST}\n${"We build web things. ".repeat(900)}`.slice(0, 19_000);
        const saved = must(await parseJob(handle.db, fake(), owner, paste(long)));
        expect(saved.existing).toBe(false);
        const job = await getJob(handle.db, owner, saved.jobId);
        expect(job?.title).toBe("Frontend Engineer");
        expect(job?.status).toBe("saved");
        expect(job?.rawText).toBe(long.trim());
        const [call] = await handle.db.select().from(aiCalls);
        expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
      });

      it("cuts only what the model reads", async () => {
        const owner = await newOwner();
        const { client, seen } = scripted(() => Promise.resolve(reply(parsedJob())));
        must(await parseJob(handle.db, client, owner, paste(`${"a ".repeat(7000)}END`)));
        expect(seen[0]?.input).not.toContain("END");
        expect(seen[0]?.input.length).toBeLessThan(JOB_AI_MAX_CHARS + 40);
      });

      it("keeps only flags that quote the post, derives quality, and refuses a non-ISO currency", async () => {
        const owner = await newOwner();
        const { client } = scripted(() =>
          Promise.resolve(
            reply(
              parsedJob({
                salary: { min: 20_000_000, max: null, currency: "Rp", period: "month" },
                redFlags: [
                  { code: "upfront_fee", severity: "high", evidence: "Pay a deposit first" },
                  { code: "other", severity: "high", evidence: "" },
                  {
                    code: "off_platform_contact",
                    severity: "medium",
                    evidence: "  contact us on   whatsapp only ",
                  },
                ],
              }),
            ),
          ),
        );
        const { jobId } = must(await parseJob(handle.db, client, owner, paste()));
        const job = await getJob(handle.db, owner, jobId);
        expect(job?.redFlags.map((f) => f.code)).toEqual(["off_platform_contact"]);
        expect(job?.quality).toBe("caution");
        expect(job?.salaryCurrency).toBeNull();
        expect(job?.salaryMin).toBe(20_000_000);
      });

      it("opens the existing job for the same text, whatever the spacing, with no AI call", async () => {
        const owner = await newOwner();
        const first = must(await parseJob(handle.db, fake(), owner, paste()));
        const { client, seen } = scripted(() => Promise.resolve(reply(parsedJob())));
        const again = must(
          await parseJob(handle.db, client, owner, paste(`  ${POST.replace(/ /g, "   ")}  `)),
        );
        expect(again).toEqual({ jobId: first.jobId, existing: true });
        expect(seen).toHaveLength(0);
        expect(await rows(owner)).toHaveLength(1);
      });

      it("keeps each owner's jobs apart", async () => {
        const a = await newOwner();
        const b = await newOwner();
        const made = must(await parseJob(handle.db, fake(), a, paste()));
        expect(await getJob(handle.db, b, made.jobId)).toBeNull();
        expect((await listJobs(handle.db, b)).total).toBe(0);
        expect(code(await setJobStatus(handle.db, b, made.jobId, "applied"))).toBe("not_found");
        expect(must(await parseJob(handle.db, fake(), b, paste())).existing).toBe(false);
      });

      it("two identical pastes at once give one job and one AI call", async () => {
        const owner = await newOwner();
        let release!: () => void;
        const gate = new Promise<void>((r) => {
          release = r;
        });
        const { client, seen } = scripted(async () => {
          await gate;
          return reply(parsedJob());
        });
        const both = [paste(), paste()].map((p) => parseJob(handle.db, client, owner, p));
        // Whichever loses the claim answers first, while the winner is held at the provider.
        const loser = await Promise.race(both);
        release();
        const results = await Promise.all(both);
        expect(code(loser)).toBe("conflict");
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(seen).toHaveLength(1);
        expect(await rows(owner)).toHaveLength(1);
      });

      it("refuses text that is too short or too long before any AI call", async () => {
        const owner = await newOwner();
        const { client, seen } = scripted(() => Promise.resolve(reply(parsedJob())));
        expect(code(await parseJob(handle.db, client, owner, paste("short")))).toBe("validation");
        expect(code(await parseJob(handle.db, client, owner, paste("x".repeat(20_001))))).toBe(
          "validation",
        );
        expect(seen).toHaveLength(0);
      });

      it("writes nothing when the provider fails or there is no title", async () => {
        const owner = await newOwner();
        const broken = scripted(() =>
          Promise.reject(new ProviderError("upstream", "http_500", "boom")),
        );
        expect(code(await parseJob(handle.db, broken.client, owner, paste()))).toBe("upstream");
        const untitled = scripted(() => Promise.resolve(reply(parsedJob({ title: "  " }))));
        expect(code(await parseJob(handle.db, untitled.client, owner, paste()))).toBe("schema");
        expect(await rows(owner)).toEqual([]);
      });
    });

    describe("tracker", () => {
      const seed = async (ownerId: string, count: number) => {
        await handle.db.insert(jobs).values(
          Array.from({ length: count }, (_, i) => ({
            ownerId,
            title: `Job ${String(i)}`,
            rawText: "x",
            contentHash: `h${String(i)}`,
            status: i % 2 === 0 ? ("saved" as const) : ("rejected" as const),
            updatedAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
          })),
        );
      };

      it("pages by 25, never more than 100, and stays inside the pages", async () => {
        const owner = await newOwner();
        await seed(owner, 130);
        const first = await listJobs(handle.db, owner);
        expect(first.rows).toHaveLength(25);
        expect(first.rows[0]?.title).toBe("Job 129");
        expect([first.total, first.pageCount]).toEqual([130, 6]);
        expect((await listJobs(handle.db, owner, { page: 6 })).rows).toHaveLength(5);
        expect((await listJobs(handle.db, owner, { page: 99 })).page).toBe(6);
        expect((await listJobs(handle.db, owner, { page: -3 })).page).toBe(1);
        expect((await listJobs(handle.db, owner, { page: Number.NaN })).page).toBe(1);
        expect((await listJobs(handle.db, owner, { pageSize: 5000 })).rows).toHaveLength(100);
        const filtered = await listJobs(handle.db, owner, { status: "rejected" });
        expect(filtered.total).toBe(65);
        expect(filtered.rows.every((r) => r.status === "rejected")).toBe(true);
        expect(filtered.counts).toEqual({ saved: 65, rejected: 65 });
      });

      it("shows the latest fit score of each job", async () => {
        const owner = await newOwner();
        await seed(owner, 2);
        const [a] = await rows(owner);
        if (!a) throw new Error("no job");
        const assessment = {
          ownerId: owner,
          jobId: a.id,
          verdict: "possible" as const,
          requirements: [],
          relevantItemIds: [],
          summary: "s",
          profileHash: "p",
        };
        await handle.db.insert(fitAssessments).values({
          ...assessment,
          score: 10,
          createdAt: new Date(Date.UTC(2026, 0, 1)),
        });
        await handle.db.insert(fitAssessments).values({ ...assessment, score: 70 });
        const list = await listJobs(handle.db, owner);
        expect(list.rows.find((r) => r.id === a.id)?.score).toBe(70);
        expect(list.rows.find((r) => r.id !== a.id)?.score).toBeNull();
      });

      it("stamps the applied date once, the first time only", async () => {
        const owner = await newOwner();
        const { jobId } = must(await parseJob(handle.db, fake(), owner, paste()));
        expect(must(await setJobStatus(handle.db, owner, jobId, "interview")).appliedAt).toBeNull();
        const first = must(await setJobStatus(handle.db, owner, jobId, "applied")).appliedAt;
        expect(first).toBeInstanceOf(Date);
        await setJobStatus(handle.db, owner, jobId, "rejected");
        await new Promise((r) => setTimeout(r, 15));
        const second = must(await setJobStatus(handle.db, owner, jobId, "applied")).appliedAt;
        expect(second?.getTime()).toBe(first?.getTime());
      });
    });
  });
}
