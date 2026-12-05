import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AI_FEATURES } from "../../src/config/ai.ts";
import { FitResult } from "../../src/features/fit/schema.ts";
import { JobParse } from "../../src/features/jobs/schema.ts";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { buildClient, createAiClient } from "../../src/lib/ai/client.ts";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderRequest,
  type ProviderResponse,
} from "../../src/lib/ai/types.ts";
import { aiCalls, user } from "../../src/lib/db/schema/index.ts";
import { createPgliteDb, type TestDbHandle } from "../db/harness.ts";

let handle: TestDbHandle;
let ownerId: string;

beforeAll(async () => {
  handle = await createPgliteDb();
  const [row] = await handle.db
    .insert(user)
    .values({ name: "Owner", email: "owner@example.test" })
    .returning({ id: user.id });
  if (!row) throw new Error("no owner");
  ownerId = row.id;
}, 120_000);

afterAll(async () => {
  await handle.close();
});

const ok = (content: string, over: Partial<ProviderResponse> = {}): ProviderResponse => ({
  content,
  finishReason: "stop",
  usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
  ...over,
});

const scripted = (
  complete: (r: ProviderRequest) => Promise<ProviderResponse>,
): ProviderAdapter => ({
  name: "fake",
  complete,
});

const FIT = JSON.stringify(FAKE_FIXTURES.fit);

const fitRequest = (targetId: string | null = crypto.randomUUID()) => ({
  feature: "fit" as const,
  ownerId,
  targetId,
  promptVersion: "fit-v1",
  system: "system prompt",
  input: "input text",
  schema: FitResult,
});

const rowsFor = (targetId: string | null) =>
  targetId === null
    ? handle.db.select().from(aiCalls)
    : handle.db.select().from(aiCalls).where(eq(aiCalls.targetId, targetId));

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("generate: success", () => {
  it("returns the parsed data and records an ok row with usage, model and prompt version", async () => {
    const client = buildClient(
      scripted(() => Promise.resolve(ok(FIT))),
      handle.db,
    );
    const req = fitRequest();
    const result = await client.generate(req);

    expect(result).toEqual({ ok: true, data: FAKE_FIXTURES.fit });
    const [row] = await rowsFor(req.targetId);
    expect(row).toMatchObject({
      ownerId,
      feature: "fit",
      provider: "fake",
      model: AI_FEATURES.fit.model,
      promptVersion: "fit-v1",
      status: "ok",
      finishReason: "stop",
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      errorCode: null,
    });
    expect(row?.estTokens).toBeGreaterThan(AI_FEATURES.fit.maxOutputTokens);
    expect(row?.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("sends the configured model, output cap, reasoning effort and a strict schema to the adapter", async () => {
    let seen: ProviderRequest | undefined;
    const client = buildClient(
      scripted((r) => {
        seen = r;
        return Promise.resolve(ok(FIT));
      }),
      handle.db,
    );
    await client.generate(fitRequest());
    expect(seen).toMatchObject({
      model: AI_FEATURES.fit.model,
      schemaName: "fit",
      maxOutputTokens: AI_FEATURES.fit.maxOutputTokens,
      reasoningEffort: "low",
      system: "system prompt",
      input: "input text",
    });
    expect(seen?.jsonSchema).toMatchObject({ type: "object", additionalProperties: false });
  });
});

describe("generate: usage unknown", () => {
  it("leaves token columns null so the quota guard keeps counting the estimate", async () => {
    const client = buildClient(
      scripted(() => Promise.resolve({ ...ok(FIT), usage: null })),
      handle.db,
    );
    const req = fitRequest();
    expect((await client.generate(req)).ok).toBe(true);
    const [row] = await rowsFor(req.targetId);
    expect(row).toMatchObject({
      status: "ok",
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    });
    expect(row?.estTokens).toBeGreaterThan(0);
  });
});

describe("generate: the pending row", () => {
  it("exists while the provider call is in flight, then becomes final", async () => {
    const gate = deferred();
    const started = deferred();
    const client = buildClient(
      scripted(async () => {
        started.release();
        await gate.promise;
        return ok(FIT);
      }),
      handle.db,
    );
    const req = fitRequest();
    const running = client.generate(req);
    await started.promise;

    const [during] = await rowsFor(req.targetId);
    expect(during?.status).toBe("pending");
    expect(during?.totalTokens).toBeNull();
    expect(during?.estTokens).toBeGreaterThan(0);

    gate.release();
    expect((await running).ok).toBe(true);
    const [after] = await rowsFor(req.targetId);
    expect(after?.status).toBe("ok");
    expect(after?.id).toBe(during?.id);
  });

  it("refuses a second call for the same feature and target while one is pending, without calling the provider", async () => {
    const gate = deferred();
    const started = deferred();
    let calls = 0;
    const client = buildClient(
      scripted(async () => {
        calls += 1;
        started.release();
        await gate.promise;
        return ok(FIT);
      }),
      handle.db,
    );
    const req = fitRequest();
    const first = client.generate(req);
    await started.promise;

    const second = await client.generate(req);
    expect(second).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(calls).toBe(1);

    gate.release();
    expect((await first).ok).toBe(true);
    // once finished, the same target can be processed again
    expect((await client.generate(req)).ok).toBe(true);
  });
});

describe("generate: failures are mapped, recorded and never left pending", () => {
  it("429 → limit, row rate_limited, retry-after in the message", async () => {
    const client = buildClient(
      scripted(() => Promise.reject(new ProviderError("rate_limited", "http_429", "x", 12))),
      handle.db,
    );
    const req = fitRequest();
    const result = await client.generate(req);
    expect(result).toMatchObject({ ok: false, error: { code: "limit" } });
    expect(result.ok ? "" : result.error.message).toContain("12 seconds");
    expect((await rowsFor(req.targetId))[0]).toMatchObject({
      status: "rate_limited",
      errorCode: "http_429",
    });
  });

  it("429 without retry-after → limit with a generic wait", async () => {
    const client = buildClient(
      scripted(() => Promise.reject(new ProviderError("rate_limited", "http_429", "x"))),
      handle.db,
    );
    const result = await client.generate(fitRequest());
    expect(result.ok ? "" : result.error.message).toContain("a minute");
  });

  it("finish_reason length → truncated, row truncated, usage kept", async () => {
    const client = buildClient(
      scripted(() => Promise.resolve(ok('{"scor', { finishReason: "length" }))),
      handle.db,
    );
    const req = fitRequest();
    expect(await client.generate(req)).toMatchObject({ ok: false, error: { code: "truncated" } });
    expect((await rowsFor(req.targetId))[0]).toMatchObject({
      status: "truncated",
      finishReason: "length",
      totalTokens: 150,
    });
  });

  it("bad JSON → schema, row schema_error", async () => {
    const client = buildClient(
      scripted(() => Promise.resolve(ok("not json at all"))),
      handle.db,
    );
    const req = fitRequest();
    expect(await client.generate(req)).toMatchObject({ ok: false, error: { code: "schema" } });
    expect((await rowsFor(req.targetId))[0]).toMatchObject({
      status: "schema_error",
      errorCode: "bad_json",
    });
  });

  it("null content → schema, row schema_error", async () => {
    const client = buildClient(
      scripted(() => Promise.resolve({ ...ok(""), content: null })),
      handle.db,
    );
    expect(await client.generate(fitRequest())).toMatchObject({
      ok: false,
      error: { code: "schema" },
    });
  });

  it("valid JSON of the wrong shape → schema, row schema_error", async () => {
    const client = buildClient(
      scripted(() => Promise.resolve(ok('{"score":"high"}'))),
      handle.db,
    );
    const req = fitRequest();
    expect(await client.generate(req)).toMatchObject({ ok: false, error: { code: "schema" } });
    expect((await rowsFor(req.targetId))[0]).toMatchObject({
      status: "schema_error",
      errorCode: "schema_mismatch",
    });
  });

  it("upstream failure → upstream, row upstream_error", async () => {
    const client = buildClient(
      scripted(() => Promise.reject(new ProviderError("upstream", "http_503", "x"))),
      handle.db,
    );
    const req = fitRequest();
    expect(await client.generate(req)).toMatchObject({ ok: false, error: { code: "upstream" } });
    expect((await rowsFor(req.targetId))[0]).toMatchObject({
      status: "upstream_error",
      errorCode: "http_503",
    });
  });

  it("an unexpected error finalises the row, then is rethrown (it is a bug, not a result)", async () => {
    const client = buildClient(
      scripted(() => Promise.reject(new Error("boom"))),
      handle.db,
    );
    const req = fitRequest();
    await expect(client.generate(req)).rejects.toThrow("boom");
    expect((await rowsFor(req.targetId))[0]).toMatchObject({
      status: "upstream_error",
      errorCode: "internal",
    });
  });

  it("leaves no pending rows behind after any outcome", async () => {
    const pending = (await handle.db.select().from(aiCalls)).filter((r) => r.status === "pending");
    expect(pending).toEqual([]);
  });
});

describe("createAiClient", () => {
  it("uses the fake provider when no key is given", async () => {
    const client = createAiClient({ db: handle.db });
    const result = await client.generate({
      feature: "parse_job",
      ownerId,
      promptVersion: "v1",
      system: "s",
      input: "i",
      schema: JobParse,
    });
    expect(result).toMatchObject({ ok: true, data: { title: "Frontend Engineer" } });
    const rows = await handle.db.select().from(aiCalls).where(eq(aiCalls.feature, "parse_job"));
    expect(rows.at(-1)?.provider).toBe("fake");
  });

  it("in production, without a key or an explicit fake, answers with an error and calls nothing", async () => {
    const before = (await handle.db.select().from(aiCalls)).length;
    const client = createAiClient({ db: handle.db, production: true });
    const result = await client.generate({
      feature: "parse_job",
      ownerId,
      promptVersion: "v1",
      system: "s",
      input: "i",
      schema: JobParse,
    });
    expect(result).toMatchObject({ ok: false, error: { code: "upstream" } });
    expect(await handle.db.select().from(aiCalls)).toHaveLength(before);
  });

  it("in production still allows an explicit fake provider", async () => {
    const client = createAiClient({ db: handle.db, production: true, provider: "fake" });
    const result = await client.generate({
      feature: "parse_job",
      ownerId,
      promptVersion: "v1",
      system: "s",
      input: "i",
      schema: JobParse,
    });
    expect(result.ok).toBe(true);
  });

  it("refuses the groq provider without a key", () => {
    expect(() => createAiClient({ db: handle.db, provider: "groq" })).toThrow(/API key/);
  });

  it("lets AI_PROVIDER-style override beat the key: fake with a key set stays fake", async () => {
    const client = createAiClient({ db: handle.db, provider: "fake", apiKey: "gsk_x" });
    const result = await client.generate({
      feature: "parse_job",
      ownerId,
      promptVersion: "v1",
      system: "s",
      input: "i",
      schema: JobParse,
    });
    expect(result.ok).toBe(true);
  });
});
