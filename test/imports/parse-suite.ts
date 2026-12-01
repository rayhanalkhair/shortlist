import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GROQ_LIMITS } from "../../src/config/ai.ts";
import { getActiveImport, parseResume } from "../../src/features/imports/service.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { buildClient, createAiClient } from "../../src/lib/ai/client.ts";
import type {
  AiClient,
  ProviderAdapter,
  ProviderRequest,
  ProviderResponse,
} from "../../src/lib/ai/types.ts";
import { ProviderError } from "../../src/lib/ai/types.ts";
import { aiCalls, resumeImports, user } from "../../src/lib/db/schema/index.ts";
import type { Result } from "../../src/lib/result.ts";
import type { TestDbHandle } from "../db/harness.ts";

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}

const code = <T>(r: Result<T>) => (r.ok ? null : r.error.code);

/** Resume-like text of an exact length (the fake provider ignores its content). */
const resumeText = (length: number) => {
  const line = "Frontend engineer at Acme, built a design system in React and TypeScript.\n";
  // End on a visible character so tidying whitespace cannot change the length.
  return line.repeat(Math.ceil(length / line.length)).slice(0, length - 1) + "x";
};

const reply = (content: unknown): ProviderResponse => ({
  content: JSON.stringify(content),
  finishReason: "stop",
  usage: { inputTokens: 800, outputTokens: 300, totalTokens: 1100 },
});

/**
 * Import parse service tests (task 2.5). Shared by PGlite and real Postgres like the other suites.
 * The AI is the fake provider or a scripted adapter; nothing here can reach the network.
 */
export function defineImportParseSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`import parse service (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;

    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });
    // The quota guard counts the whole minute window across owners; start every test with it empty.
    afterEach(async () => {
      await handle.db.delete(resumeImports);
      await handle.db.delete(aiCalls);
    });

    const newOwner = async () => {
      n += 1;
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `import${String(n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };

    const fake = (): AiClient => createAiClient({ db: handle.db, provider: "fake" });
    const scripted = (
      complete: (r: ProviderRequest) => Promise<ProviderResponse>,
    ): { client: AiClient; calls: () => number } => {
      let calls = 0;
      const adapter: ProviderAdapter = {
        name: "fake",
        complete: (r) => {
          calls += 1;
          return complete(r);
        },
      };
      return { client: buildClient(adapter, handle.db), calls: () => calls };
    };
    const callsFor = (ownerId: string) =>
      handle.db.select().from(aiCalls).where(eq(aiCalls.ownerId, ownerId));
    const importsFor = (ownerId: string) =>
      handle.db.select().from(resumeImports).where(eq(resumeImports.ownerId, ownerId));

    describe("the happy path", () => {
      it("parses through the AI client and leaves a `parsed` import linked to its ai_calls row", async () => {
        const owner = await newOwner();
        const text = resumeText(3000);
        const data = must(await parseResume(handle.db, fake(), owner, { source: "text", text }));

        expect(data.parsed.header.fullName).toBe(FAKE_FIXTURES.import.header.fullName);
        const [row] = await importsFor(owner);
        expect(row?.id).toBe(data.importId);
        expect(row?.status).toBe("parsed");
        expect(row?.source).toBe("text");
        expect(row?.rawText).toBe(text.trim());
        expect(row?.resolvedAt).toBeNull();
        expect(row?.parsed).toEqual(data.parsed);

        const [call] = await callsFor(owner);
        expect(call?.feature).toBe("import");
        expect(call?.status).toBe("ok");
        expect(row?.aiCallId).toBe(call?.id);
      });

      it("accepts exactly the cap and stays inside the per-request token budget", async () => {
        const owner = await newOwner();
        must(
          await parseResume(handle.db, fake(), owner, { source: "text", text: resumeText(10_000) }),
        );
        const [call] = await callsFor(owner);
        expect(call?.status).toBe("ok");
        expect(call?.estTokens).toBeLessThanOrEqual(GROQ_LIMITS.maxRequestTokens);
      });

      it("exposes the import in progress to its owner only", async () => {
        const a = await newOwner();
        const b = await newOwner();
        const made = must(
          await parseResume(handle.db, fake(), a, { source: "pdf", text: resumeText(500) }),
        );
        expect((await getActiveImport(handle.db, a))?.id).toBe(made.importId);
        expect(await getActiveImport(handle.db, b)).toBeNull();
      });
    });

    describe("input is checked before the AI is called", () => {
      it("rejects text over the cap with no provider call, no ai_calls row and no import", async () => {
        const owner = await newOwner();
        const { client, calls } = scripted(() => Promise.resolve(reply(FAKE_FIXTURES.import)));
        const res = await parseResume(handle.db, client, owner, {
          source: "text",
          text: resumeText(10_001),
        });
        expect(code(res)).toBe("validation");
        expect(res.ok ? "" : res.error.message).toMatch(/10,000/);
        expect(calls()).toBe(0);
        expect(await callsFor(owner)).toEqual([]);
        expect(await importsFor(owner)).toEqual([]);
      });

      it("measures the cap after whitespace is tidied, not on the raw paste", async () => {
        const owner = await newOwner();
        const padded = `${" ".repeat(5000)}${resumeText(9000)}${"\n\n\n\n".repeat(500)}`;
        const res = await parseResume(handle.db, fake(), owner, { source: "text", text: padded });
        expect(code(res)).toBeNull();
      });

      it("rejects text too short to be a resume (for example a scanned PDF)", async () => {
        const owner = await newOwner();
        const { client, calls } = scripted(() => Promise.resolve(reply(FAKE_FIXTURES.import)));
        const res = await parseResume(handle.db, client, owner, {
          source: "pdf",
          text: "  tiny  ",
        });
        expect(code(res)).toBe("validation");
        expect(calls()).toBe(0);
      });
    });

    describe("model output is cleaned before it is stored", () => {
      it("drops empty bullets and items, bad dates and unsafe links, and merges repeated skills", async () => {
        const owner = await newOwner();
        const dirty = {
          header: {
            fullName: "  Budi Santoso ",
            headline: "",
            email: "budi@example.test",
            phone: null,
            location: " Bandung ",
            links: [
              { label: "Site", url: "https://budi.test" },
              { label: "Bad", url: "javascript:alert(1)" },
              { label: "", url: "https://x.test" },
            ],
          },
          summary: "   ",
          items: [
            {
              kind: "experience",
              title: " Engineer ",
              org: "Acme",
              location: null,
              startDate: "2020-13",
              endDate: "2022-01",
              isCurrent: true,
              bullets: ["  Built a thing  ", "", "   "],
            },
            {
              kind: "project",
              title: "   ",
              org: null,
              location: null,
              startDate: null,
              endDate: null,
              isCurrent: false,
              bullets: [],
            },
          ],
          skills: [
            { name: "TypeScript", category: null },
            { name: " typescript ", category: "Languages" },
            { name: "", category: null },
          ],
        };
        const { client } = scripted(() => Promise.resolve(reply(dirty)));
        const { parsed } = must(
          await parseResume(handle.db, client, owner, { source: "text", text: resumeText(800) }),
        );

        expect(parsed.header.fullName).toBe("Budi Santoso");
        expect(parsed.header.headline).toBeNull();
        expect(parsed.header.location).toBe("Bandung");
        expect(parsed.header.links).toEqual([{ label: "Site", url: "https://budi.test" }]);
        expect(parsed.summary).toBeNull();
        expect(parsed.items).toHaveLength(1);
        const item = parsed.items[0];
        expect(item?.title).toBe("Engineer");
        expect(item?.startDate).toBeNull(); // 2020-13 is not a month
        expect(item?.endDate).toBeNull(); // a current role has no end date
        expect(item?.bullets).toEqual(["Built a thing"]);
        expect(parsed.skills).toEqual([{ name: "TypeScript", category: "Languages" }]);
      });
    });

    describe("failures", () => {
      it("returns the AI error, writes no import and leaves the earlier one alone", async () => {
        const owner = await newOwner();
        const first = must(
          await parseResume(handle.db, fake(), owner, { source: "text", text: resumeText(800) }),
        );
        const broken = scripted(() =>
          Promise.reject(new ProviderError("upstream", "http_500", "boom")),
        );
        const res = await parseResume(handle.db, broken.client, owner, {
          source: "text",
          text: resumeText(900),
        });
        expect(code(res)).toBe("upstream");
        expect(await importsFor(owner)).toHaveLength(1);
        expect((await getActiveImport(handle.db, owner))?.id).toBe(first.importId);
      });

      it("maps an answer in the wrong shape to `schema` and writes no import", async () => {
        const owner = await newOwner();
        const { client } = scripted(() => Promise.resolve(reply({ nope: true })));
        const res = await parseResume(handle.db, client, owner, {
          source: "text",
          text: resumeText(800),
        });
        expect(code(res)).toBe("schema");
        expect(await importsFor(owner)).toEqual([]);
      });

      it("ignores a second click while the first import is running", async () => {
        const owner = await newOwner();
        let release!: () => void;
        const gate = new Promise<void>((r) => {
          release = r;
        });
        const { client, calls } = scripted(async () => {
          await gate;
          return reply(FAKE_FIXTURES.import);
        });
        const input = { source: "text" as const, text: resumeText(800) };
        const firstRun = parseResume(handle.db, client, owner, input);
        // Let the first call reach the provider (its pending row is the claim).
        await new Promise((r) => setTimeout(r, 200));
        const second = await parseResume(handle.db, client, owner, input);
        release();
        expect(code(await firstRun)).toBeNull();
        expect(code(second)).toBe("conflict");
        expect(calls()).toBe(1);
        expect(await importsFor(owner)).toHaveLength(1);
      });
    });

    describe("one import at a time", () => {
      it("discards the previous `parsed` import, and its text, when a new one succeeds", async () => {
        const owner = await newOwner();
        const first = must(
          await parseResume(handle.db, fake(), owner, { source: "text", text: resumeText(800) }),
        );
        const second = must(
          await parseResume(handle.db, fake(), owner, { source: "text", text: resumeText(900) }),
        );
        const [old] = await handle.db
          .select()
          .from(resumeImports)
          .where(and(eq(resumeImports.id, first.importId), eq(resumeImports.ownerId, owner)));
        expect(old?.status).toBe("discarded");
        expect(old?.rawText).toBeNull();
        expect(old?.parsed).toBeNull();
        expect(old?.resolvedAt).not.toBeNull();
        expect((await getActiveImport(handle.db, owner))?.id).toBe(second.importId);
      });
    });
  });
}
