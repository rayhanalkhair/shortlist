import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildExtractInput,
  CHUNK_CHARS,
  CHUNK_LINKS,
  chunkText,
  EXTRACT_SYSTEM_PROMPT,
  extractEmail,
} from "../../src/features/intake/email/extract.ts";
import { ingestEmail } from "../../src/features/intake/email/ingest.ts";
import { retryEmails } from "../../src/features/intake/email/retry.ts";
import { LeadExtractResult } from "../../src/features/intake/email/schema.ts";
import { AI_FEATURES, BACKGROUND_LIMITS } from "../../src/config/ai.ts";
import { estimateTokens } from "../../src/lib/ai/estimate.ts";
import { toGroqSchema } from "../../src/lib/ai/json-schema.ts";
import type { AiClient, GenerateRequest } from "../../src/lib/ai/types.ts";
import { inboundEmails, jobLeads, user } from "../../src/lib/db/schema/index.ts";
import { fail, ok, type ErrorCode, type Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { mail } from "./ingest-suite.ts";

/**
 * Synthetic alerts only. They show the pipeline, not that real Glints, JobStreet or LinkedIn mail
 * is read well: no real samples were available.
 */
const alert = (count: number, query = "") =>
  Array.from(
    { length: count },
    (_, i) =>
      `<p><a href="https://jobs.example.test/${String(i + 1)}${query}">Engineer ${String(i + 1)}</a> Acme, Jakarta</p>`,
  ).join("");

/** Answers like a model that reads every alias it is shown. */
function reader(failures: ErrorCode[] = [], seen: string[] = []): AiClient {
  return {
    generate<T>(request: GenerateRequest<T>): Promise<Result<T>> {
      seen.push(request.input);
      const code = failures.shift();
      if (code) return Promise.resolve(fail(code, "no"));
      const leads = [...request.input.matchAll(/\[(l\d+)\]/g)].map((m) => ({
        link: m[1] ?? "",
        title: `Engineer ${m[1] ?? ""}`,
        company: "Acme",
        location: null,
      }));
      return Promise.resolve(ok(request.schema.parse({ leads })));
    },
  };
}

describe("chunking", () => {
  it("keeps one request under the background minute ceiling", () => {
    const est = estimateTokens({
      system: EXTRACT_SYSTEM_PROMPT,
      jsonSchema: toGroqSchema(LeadExtractResult),
      input: buildExtractInput("s".repeat(500), "x".repeat(CHUNK_CHARS)),
      maxOutputTokens: AI_FEATURES.lead_extract.maxOutputTokens,
    });
    expect(est).toBeLessThanOrEqual(BACKGROUND_LIMITS.tokensPerMinute);
  });

  it("bounds each chunk, never splits an alias and leaves nothing out", () => {
    const lines = Array.from({ length: 600 }, (_, i) => `[l${String(i + 1)}] Engineer, Acme`);
    for (const text of [lines.join("\n"), lines.join(" ")]) {
      const chunks = chunkText(text);
      for (const chunk of chunks) {
        expect(chunk.length).toBeLessThanOrEqual(CHUNK_CHARS);
        expect(chunk.match(/\[l\d+\]/g)?.length ?? 0).toBeLessThanOrEqual(CHUNK_LINKS);
      }
      expect(chunks.join(" ").match(/\[l\d+\]/g)).toHaveLength(600);
    }
    const long = chunkText(`${"word ".repeat(5000)}end`);
    for (const chunk of long) expect(chunk.length).toBeLessThanOrEqual(CHUNK_CHARS);
    expect(long.join(" ").split(/\s+/)).toHaveLength(5001);
  });
});

export function defineExtractSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`lead extraction (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;
    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const newOwner = async () => {
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `extract${String(++n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };
    const emails = (owner: string) =>
      handle.db
        .select()
        .from(inboundEmails)
        .where(eq(inboundEmails.ownerId, owner))
        .orderBy(asc(inboundEmails.messageId));
    const leads = (owner: string) =>
      handle.db.select().from(jobLeads).where(eq(jobLeads.ownerId, owner));

    const stored = async (owner: string, html: string, messageId = "m1") => {
      await ingestEmail(handle.db, owner, mail({ messageId, text: null, html }));
      const row = (await emails(owner)).find((e) => e.messageId === messageId);
      if (!row) throw new Error("not stored");
      return row.id;
    };

    it("turns ten jobs into ten leads and drops the text", async () => {
      const owner = await newOwner();
      const id = await stored(owner, alert(10));
      expect(await extractEmail(handle.db, reader(), owner, id)).toEqual({ status: "extracted" });
      const found = await leads(owner);
      expect(found).toHaveLength(10);
      expect(found[0]).toMatchObject({ source: "email_linkedin", status: "new", company: "Acme" });
      expect((await emails(owner))[0]).toMatchObject({
        status: "extracted",
        leadCount: 10,
        text: null,
        links: null,
      });
    });

    it("adds nothing for the same alert again, even with new tracking", async () => {
      const owner = await newOwner();
      await extractEmail(
        handle.db,
        reader(),
        owner,
        await stored(owner, alert(3, "?trackingId=a")),
      );
      const again = await stored(owner, alert(3, "?trackingId=b"), "m2");
      await extractEmail(handle.db, reader(), owner, again);
      expect(await leads(owner)).toHaveLength(3);
      expect((await emails(owner))[1]).toMatchObject({ leadCount: 0 });
    });

    it("takes only links it showed the model, and never an address from the answer", async () => {
      const owner = await newOwner();
      const id = await stored(owner, alert(1));
      const liar: AiClient = {
        generate: <T>(request: GenerateRequest<T>) =>
          Promise.resolve(
            ok(
              request.schema.parse({
                leads: [
                  { link: "l9", title: "Ghost", company: null, location: null },
                  {
                    link: "https://evil.example.test",
                    title: "Evil",
                    company: null,
                    location: null,
                  },
                  { link: "l1", title: "   ", company: null, location: null },
                  {
                    link: "[l1]",
                    title: `Real${String.fromCharCode(0)}`,
                    company: "",
                    location: null,
                  },
                ],
              }),
            ),
          ),
      };
      await extractEmail(handle.db, liar, owner, id);
      expect(await leads(owner)).toMatchObject([
        { url: "https://jobs.example.test/1", title: "Real", company: null },
      ]);
    });

    it("does not touch another owner's mail", async () => {
      const owner = await newOwner();
      const id = await stored(owner, alert(1));
      const other = await newOwner();
      expect(await extractEmail(handle.db, reader(), other, id)).toEqual({ status: "skipped" });
    });

    it("defers on a limit without using a try, and goes on from the chunk it reached", async () => {
      const owner = await newOwner();
      const id = await stored(owner, alert(150));
      const seen: string[] = [];
      let calls = 0;
      const oneThenFull: AiClient = {
        generate: (request) =>
          calls++ === 0
            ? reader([], seen).generate(request)
            : Promise.resolve(fail("limit", "full")),
      };
      expect(await extractEmail(handle.db, oneThenFull, owner, id)).toEqual({
        status: "deferred",
        limit: true,
      });
      expect((await emails(owner))[0]).toMatchObject({
        status: "received",
        attempts: 0,
        nextChunk: 1,
      });
      const rest: string[] = [];
      await extractEmail(handle.db, reader([], rest), owner, id);
      // Resumed at the second chunk, which starts at the sixteenth link.
      expect(rest[0]).toContain("[l16]");
      expect(rest[0]).not.toContain("[l15]");
      expect(await leads(owner)).toHaveLength(150);
      expect((await emails(owner))[0]).toMatchObject({ status: "extracted" });
    });

    it("tries a failed mail once per run and gives up after three tries", async () => {
      const owner = await newOwner();
      await stored(owner, alert(1));
      const seen: string[] = [];
      const broken = reader(["schema", "truncated", "schema", "schema"], seen);
      for (let run = 1; run <= 3; run += 1) {
        expect(await retryEmails(handle.db, broken, owner)).toMatchObject({ failed: 1 });
        expect(seen).toHaveLength(run);
      }
      expect(await retryEmails(handle.db, broken, owner)).toMatchObject({ failed: 0 });
      expect(seen).toHaveLength(3);
      expect((await emails(owner))[0]).toMatchObject({ status: "failed", attempts: 3 });
    });

    it("uses no try on an outage, and reads the mail once the service is back", async () => {
      const owner = await newOwner();
      await stored(owner, alert(1));
      const down = reader(["upstream", "upstream", "upstream", "upstream"]);
      for (let run = 0; run < 4; run += 1) await retryEmails(handle.db, down, owner);
      expect((await emails(owner))[0]).toMatchObject({ status: "failed", attempts: 0 });
      expect(await retryEmails(handle.db, reader(), owner)).toMatchObject({ extracted: 1 });
      expect(await leads(owner)).toHaveLength(1);
    });

    it("counts tries afresh once a chunk is read", async () => {
      const owner = await newOwner();
      const id = await stored(owner, alert(40));
      await extractEmail(handle.db, reader(["schema"]), owner, id);
      expect((await emails(owner))[0]).toMatchObject({ attempts: 1 });
      let calls = 0;
      const oneThenFull: AiClient = {
        generate: (request) =>
          calls++ === 0 ? reader().generate(request) : Promise.resolve(fail("limit", "full")),
      };
      await extractEmail(handle.db, oneThenFull, owner, id);
      expect((await emails(owner))[0]).toMatchObject({ attempts: 0, nextChunk: 1 });
    });

    it("reads new mail before mail that failed", async () => {
      const owner = await newOwner();
      await stored(owner, alert(1), "a");
      await retryEmails(handle.db, reader(["upstream"]), owner);
      const newer = await stored(owner, alert(2), "b");
      await handle.db
        .update(inboundEmails)
        .set({ receivedAt: new Date("2026-02-01T00:00:00Z") })
        .where(eq(inboundEmails.id, newer));
      const seen: string[] = [];
      await retryEmails(handle.db, reader([], seen), owner);
      expect(seen[0]).toContain("[l2]");
    });

    it("ends a run at the first limit but goes past a mail already being read", async () => {
      const owner = await newOwner();
      await stored(owner, alert(1), "a");
      await stored(owner, alert(1), "b");
      await stored(owner, alert(1), "c");
      const seen: string[] = [];
      expect(await retryEmails(handle.db, reader(["conflict", "limit"], seen), owner)).toEqual({
        extracted: 0,
        failed: 0,
        deferred: 2,
      });
      expect(seen).toHaveLength(2);
    });
  });
}
