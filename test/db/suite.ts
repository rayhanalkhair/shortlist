import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  aiCalls,
  fitAssessments,
  inboundEmails,
  interviewQuestionSets,
  jobLeads,
  jobRuns,
  searchPrefs,
  mockSessions,
  mockTurns,
  jobs,
  profileItems,
  resumeVersions,
  skills,
  starStories,
  starStoryItems,
  user,
} from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "./harness.ts";

/** Message of an error plus every `cause` below it (Drizzle wraps driver errors). */
function errorText(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  while (current instanceof Error) {
    parts.push(current.message);
    current = current.cause;
  }
  return parts.join(" | ");
}

/** First row of an INSERT ... RETURNING, or a clear failure instead of a non-null assertion. */
function firstId(rows: { id: string }[]): string {
  const row = rows[0];
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

/** `db.execute()` returns `{ rows }` on node-postgres and PGlite alike; normalise defensively. */
function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  if (typeof result === "object" && result !== null && "rows" in result) {
    return (result as { rows: Record<string, unknown>[] }).rows;
  }
  throw new Error("unexpected execute() result shape");
}

async function expectDbError(promise: Promise<unknown>, pattern: RegExp) {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err, "expected the statement to fail").toBeDefined();
  expect(errorText(err)).toMatch(pattern);
}

/**
 * Constraint and trigger tests that run against both PGlite (fast, always) and a real Postgres
 * server (when TEST_PG_URL is set). Migrations are the real ones in ./drizzle.
 */
export function defineDbSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`db constraints (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;

    beforeAll(async () => {
      handle = await setup();
    }, 120_000);

    afterAll(async () => {
      await handle.close();
    });

    const newOwner = async () => {
      n += 1;
      return firstId(
        await handle.db
          .insert(user)
          .values({ name: "Test", email: `owner${String(n)}@example.test` })
          .returning({ id: user.id }),
      );
    };

    const newJob = async (ownerId: string, hash = `hash-${String(++n)}`) => {
      return firstId(
        await handle.db
          .insert(jobs)
          .values({ ownerId, rawText: "post", contentHash: hash, title: "Engineer" })
          .returning({ id: jobs.id }),
      );
    };

    const newVersion = async (
      ownerId: string,
      jobId: string | null,
      version: number,
      extra: Partial<typeof resumeVersions.$inferInsert> = {},
    ) => {
      return firstId(
        await handle.db
          .insert(resumeVersions)
          .values({ ownerId, jobId, version, content: { summary: "s" }, ...extra })
          .returning({ id: resumeVersions.id }),
      );
    };

    it("applies all migrations, including the frozen-row trigger", async () => {
      const tables = rowsOf(
        await handle.db.execute(
          sql`select count(*)::int as n from information_schema.tables where table_schema = 'public'`,
        ),
      );
      expect(tables[0]?.n).toBe(29);
      const triggers = rowsOf(
        await handle.db.execute(
          sql`select tgname from pg_trigger where tgname like 'resume_versions_%_guard' and not tgisinternal order by tgname`,
        ),
      );
      expect(triggers.map((t) => t.tgname)).toEqual([
        "resume_versions_frozen_guard",
        "resume_versions_truncate_guard",
      ]);
    });

    describe("jobs", () => {
      it("rejects the same content_hash for one owner", async () => {
        const owner = await newOwner();
        await newJob(owner, "dup-hash");
        await expectDbError(newJob(owner, "dup-hash"), /unique|duplicate/i);
      });

      it("allows the same content_hash for different owners", async () => {
        const a = await newOwner();
        const b = await newOwner();
        await newJob(a, "shared-hash");
        await expect(newJob(b, "shared-hash")).resolves.toBeTypeOf("string");
      });
    });

    describe("skills", () => {
      it("rejects a case-only duplicate name for one owner", async () => {
        const owner = await newOwner();
        await handle.db.insert(skills).values({ ownerId: owner, name: "React" });
        await expectDbError(
          handle.db.insert(skills).values({ ownerId: owner, name: "react" }),
          /unique|duplicate/i,
        );
      });

      it("allows the same skill name for different owners", async () => {
        const a = await newOwner();
        const b = await newOwner();
        await handle.db.insert(skills).values({ ownerId: a, name: "Go" });
        await expect(
          handle.db.insert(skills).values({ ownerId: b, name: "Go" }),
        ).resolves.toBeDefined();
      });
    });

    describe("resume_versions", () => {
      it("treats a null job_id as equal (NULLS NOT DISTINCT) for version numbers", async () => {
        const owner = await newOwner();
        await newVersion(owner, null, 1);
        await expectDbError(newVersion(owner, null, 1), /unique|duplicate/i);
        await expect(newVersion(owner, null, 2)).resolves.toBeTypeOf("string");
      });

      it("rejects a duplicate idempotency_key", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const key = crypto.randomUUID();
        await newVersion(owner, job, 1, { idempotencyKey: key });
        await expectDbError(
          newVersion(owner, job, 2, { idempotencyKey: key }),
          /unique|duplicate/i,
        );
      });

      it("allows draft edits and the draft -> frozen update", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const id = await newVersion(owner, job, 1);
        await handle.db
          .update(resumeVersions)
          .set({ content: { summary: "edited" } })
          .where(eq(resumeVersions.id, id));
        await handle.db
          .update(resumeVersions)
          .set({ status: "frozen", frozenAt: new Date() })
          .where(eq(resumeVersions.id, id));
        const [row] = await handle.db
          .select({ status: resumeVersions.status })
          .from(resumeVersions)
          .where(eq(resumeVersions.id, id));
        expect(row?.status).toBe("frozen");
      });

      it("blocks UPDATE of a frozen row", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const id = await newVersion(owner, job, 1, { status: "frozen", frozenAt: new Date() });
        await expectDbError(
          handle.db
            .update(resumeVersions)
            .set({ content: { summary: "tamper" } })
            .where(eq(resumeVersions.id, id)),
          /is frozen/,
        );
      });

      it("blocks un-freezing a frozen row", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const id = await newVersion(owner, job, 1, { status: "frozen", frozenAt: new Date() });
        await expectDbError(
          handle.db
            .update(resumeVersions)
            .set({ status: "draft" })
            .where(eq(resumeVersions.id, id)),
          /is frozen/,
        );
      });

      it("blocks DELETE of a frozen row but allows DELETE of a draft", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const frozen = await newVersion(owner, job, 1, { status: "frozen", frozenAt: new Date() });
        const draft = await newVersion(owner, job, 2);
        await expectDbError(
          handle.db.delete(resumeVersions).where(eq(resumeVersions.id, frozen)),
          /is frozen/,
        );
        await handle.db.delete(resumeVersions).where(eq(resumeVersions.id, draft));
        const left = await handle.db
          .select({ id: resumeVersions.id })
          .from(resumeVersions)
          .where(and(eq(resumeVersions.ownerId, owner), eq(resumeVersions.jobId, job)));
        expect(left.map((r) => r.id)).toEqual([frozen]);
      });

      it("blocks TRUNCATE of the table", async () => {
        await expectDbError(
          handle.db.execute(sql`truncate table resume_versions cascade`),
          /cannot be truncated/,
        );
      });

      it("lets a new draft clone point at a frozen parent without touching the parent", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const parent = await newVersion(owner, job, 1, { status: "frozen", frozenAt: new Date() });
        await expect(newVersion(owner, job, 2, { parentId: parent })).resolves.toBeTypeOf("string");
      });

      it("restricts deleting a job that still has versions", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        await newVersion(owner, job, 1);
        await expectDbError(
          handle.db.delete(jobs).where(eq(jobs.id, job)),
          /foreign key|violates/i,
        );
      });
    });

    describe("fit_assessments", () => {
      const base = (ownerId: string, jobId: string, score: number) => ({
        ownerId,
        jobId,
        score,
        verdict: "possible" as const,
        requirements: [],
        relevantItemIds: [],
        summary: "s",
        profileHash: "h",
      });

      it("accepts scores 0 and 100 and rejects 101 and -1", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        await handle.db.insert(fitAssessments).values(base(owner, job, 0));
        await handle.db.insert(fitAssessments).values(base(owner, job, 100));
        await expectDbError(
          handle.db.insert(fitAssessments).values(base(owner, job, 101)),
          /check/i,
        );
        await expectDbError(
          handle.db.insert(fitAssessments).values(base(owner, job, -1)),
          /check/i,
        );
      });
    });

    describe("prep tables", () => {
      it("removes a story's link when its profile item is deleted, and keeps the story", async () => {
        const owner = await newOwner();
        const item = firstId(
          await handle.db
            .insert(profileItems)
            .values({ ownerId: owner, kind: "experience", title: "Engineer" })
            .returning({ id: profileItems.id }),
        );
        const story = firstId(
          await handle.db
            .insert(starStories)
            .values({
              ownerId: owner,
              title: "T",
              situation: "",
              task: "",
              action: "a",
              result: "",
            })
            .returning({ id: starStories.id }),
        );
        await handle.db
          .insert(starStoryItems)
          .values({ ownerId: owner, storyId: story, itemId: item });
        await handle.db.delete(profileItems).where(eq(profileItems.id, item));
        const links = await handle.db
          .select()
          .from(starStoryItems)
          .where(eq(starStoryItems.storyId, story));
        expect(links).toHaveLength(0);
        const kept = await handle.db.select().from(starStories).where(eq(starStories.id, story));
        expect(kept[0]?.status).toBe("draft");
      });

      it("allows one question set per idempotency key, and keeps a job that has sets", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const set = {
          ownerId: owner,
          jobId: job,
          questions: [],
          idempotencyKey: crypto.randomUUID(),
        };
        await handle.db.insert(interviewQuestionSets).values(set);
        await expectDbError(
          handle.db.insert(interviewQuestionSets).values(set),
          /unique|duplicate/i,
        );
        await expectDbError(handle.db.delete(jobs).where(eq(jobs.id, job)), /foreign key/i);
      });
    });

    describe("mock tables", () => {
      const script = async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        const set = firstId(
          await handle.db
            .insert(interviewQuestionSets)
            .values({
              ownerId: owner,
              jobId: job,
              questions: [],
              idempotencyKey: crypto.randomUUID(),
            })
            .returning({ id: interviewQuestionSets.id }),
        );
        return { ownerId: owner, jobId: job, questionSetId: set };
      };
      const start = async (values: Awaited<ReturnType<typeof script>>) =>
        firstId(
          await handle.db.insert(mockSessions).values(values).returning({ id: mockSessions.id }),
        );

      it("allows one active session per job, and an abandoned or finished one frees it", async () => {
        const values = await script();
        for (const status of ["abandoned", "finished"] as const) {
          const id = await start(values);
          await expectDbError(handle.db.insert(mockSessions).values(values), /unique|duplicate/i);
          await handle.db.update(mockSessions).set({ status }).where(eq(mockSessions.id, id));
        }
        await start(values);
      });

      it("allows one turn per number, and keeps a question set a session uses", async () => {
        const values = await script();
        const sessionId = await start(values);
        const turn = {
          ownerId: values.ownerId,
          sessionId,
          seq: 1,
          question: "Why?",
          isFollowUp: false,
          answer: "Because.",
        };
        await handle.db.insert(mockTurns).values(turn);
        await expectDbError(handle.db.insert(mockTurns).values(turn), /unique|duplicate/i);
        await expectDbError(
          handle.db
            .delete(interviewQuestionSets)
            .where(eq(interviewQuestionSets.id, values.questionSetId)),
          /foreign key/i,
        );
      });
    });

    describe("intake tables", () => {
      const lead = (ownerId: string, source: "email_glints" | "email_linkedin") => ({
        ownerId,
        source,
        externalId: "same",
        url: "https://jobs.example.test/1",
        title: "Engineer",
      });

      it("allows one lead per source and external id", async () => {
        const owner = await newOwner();
        await handle.db.insert(jobLeads).values(lead(owner, "email_glints"));
        await expectDbError(
          handle.db.insert(jobLeads).values(lead(owner, "email_glints")),
          /unique|duplicate/i,
        );
        await handle.db.insert(jobLeads).values(lead(owner, "email_linkedin"));
      });

      it("keeps a job that a lead points at", async () => {
        const owner = await newOwner();
        const job = await newJob(owner);
        await handle.db.insert(jobLeads).values({ ...lead(owner, "email_glints"), jobId: job });
        await expectDbError(handle.db.delete(jobs).where(eq(jobs.id, job)), /foreign key/i);
      });

      it("stores one message once", async () => {
        const owner = await newOwner();
        const email = {
          ownerId: owner,
          messageId: "m1",
          fromAddress: "a@example.test",
          senderVerified: true,
          source: "email_other" as const,
          subject: "s",
          receivedAt: new Date(),
        };
        await handle.db.insert(inboundEmails).values(email);
        await expectDbError(handle.db.insert(inboundEmails).values(email), /unique|duplicate/i);
      });

      it("allows one running run per kind", async () => {
        const owner = await newOwner();
        await handle.db.insert(jobRuns).values({ ownerId: owner, kind: "intake" });
        await expectDbError(
          handle.db.insert(jobRuns).values({ ownerId: owner, kind: "intake" }),
          /unique|duplicate/i,
        );
        await handle.db.insert(jobRuns).values({ ownerId: owner, kind: "intake", status: "done" });
      });

      it("keeps salary and currency together", async () => {
        const owner = await newOwner();
        await expectDbError(
          handle.db.insert(searchPrefs).values({ ownerId: owner, minSalary: 5 }),
          /check/i,
        );
      });

      it("accepts the intake AI features", async () => {
        const owner = await newOwner();
        for (const feature of ["lead_extract", "triage"]) {
          await handle.db.insert(aiCalls).values({
            ownerId: owner,
            feature,
            provider: "fake",
            model: "openai/gpt-oss-20b",
            promptVersion: "v1",
            estTokens: 1,
          });
        }
      });
    });

    describe("ai_calls", () => {
      const call = (
        ownerId: string,
        feature: string,
        targetId: string | null,
        status: "pending" | "ok" = "pending",
      ) => ({
        ownerId,
        feature,
        targetId,
        provider: "fake",
        model: "openai/gpt-oss-20b",
        promptVersion: "v1",
        estTokens: 100,
        status,
      });

      it("rejects an unknown feature", async () => {
        const owner = await newOwner();
        await expectDbError(
          handle.db.insert(aiCalls).values(call(owner, "not_a_feature", null)),
          /check/i,
        );
      });

      it("accepts the prep features", async () => {
        const owner = await newOwner();
        for (const feature of ["star_draft", "questions", "mock_turn", "mock_summary"]) {
          await handle.db.insert(aiCalls).values(call(owner, feature, null));
        }
      });

      it("accepts the audio features with seconds, and refuses negative seconds", async () => {
        const owner = await newOwner();
        for (const feature of ["stt", "tts"]) {
          await handle.db
            .insert(aiCalls)
            .values({ ...call(owner, feature, null), audioSeconds: 12 });
        }
        await expectDbError(
          handle.db.insert(aiCalls).values({ ...call(owner, "stt", null), audioSeconds: -1 }),
          /check/i,
        );
      });

      it("allows only one pending call per owner + feature + target", async () => {
        const owner = await newOwner();
        const target = crypto.randomUUID();
        await handle.db.insert(aiCalls).values(call(owner, "fit", target));
        await expectDbError(
          handle.db.insert(aiCalls).values(call(owner, "fit", target)),
          /unique|duplicate/i,
        );
        // another feature, another target and a finished call are all fine
        await handle.db.insert(aiCalls).values(call(owner, "tailor", target));
        await handle.db.insert(aiCalls).values(call(owner, "fit", crypto.randomUUID()));
        await handle.db.insert(aiCalls).values(call(owner, "fit", target, "ok"));
      });

      it("does not apply the claim to calls without a target", async () => {
        const owner = await newOwner();
        await handle.db.insert(aiCalls).values(call(owner, "import", null));
        await expect(
          handle.db.insert(aiCalls).values(call(owner, "import", null)),
        ).resolves.toBeDefined();
      });
    });
  });
}
