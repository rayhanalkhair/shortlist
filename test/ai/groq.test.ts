import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { FAKE_FIXTURES } from "../../src/lib/ai/adapters/fixtures.ts";
import { createGroqAdapter } from "../../src/lib/ai/adapters/groq.ts";
import { toGroqSchema } from "../../src/lib/ai/json-schema.ts";
import { FitResult } from "../../src/features/fit/schema.ts";
import { defineAdapterContract, requestFor } from "./contract.ts";

const URL = "https://api.groq.com/openai/v1/chat/completions";
const KEY = "gsk_test_key_do_not_leak";

interface Captured {
  headers: Headers;
  body: Record<string, unknown>;
}

/** Answers like Groq would: the fixture for whichever feature the request names. */
const happy = http.post(URL, async ({ request }) => {
  const body = (await request.json()) as { response_format: { json_schema: { name: string } } };
  const name = body.response_format.json_schema.name as keyof typeof FAKE_FIXTURES;
  return HttpResponse.json({
    choices: [{ message: { content: JSON.stringify(FAKE_FIXTURES[name]) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
  });
});

const server = setupServer(happy);
/** Requests with no handler. They must fail the test, never reach the real network. */
const unhandled: string[] = [];
beforeAll(() => {
  server.listen({
    onUnhandledFrame({ frame, defaults }) {
      unhandled.push((frame.data as { request: Request }).request.url);
      defaults.error();
    },
  });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const adapter = () => createGroqAdapter({ apiKey: KEY });

defineAdapterContract("groq (MSW)", adapter);

describe("test safety", () => {
  it("blocks a request that has no handler instead of letting it reach the network", async () => {
    unhandled.length = 0;
    const stray = createGroqAdapter({ apiKey: KEY, baseUrl: "https://not-mocked.example.test" });
    await expect(stray.complete(requestFor("fit"))).rejects.toMatchObject({ kind: "upstream" });
    expect(unhandled.length).toBe(1);
    expect(unhandled[0]).toContain("not-mocked.example.test");
    unhandled.length = 0;
  });
});

describe("groq adapter request", () => {
  it("sends strict json_schema, reasoning_effort, the output cap and both messages", async () => {
    let captured: Captured | undefined;
    server.use(
      http.post(URL, async ({ request }) => {
        captured = {
          headers: request.headers,
          body: (await request.json()) as Record<string, unknown>,
        };
        return HttpResponse.json({
          choices: [
            { message: { content: JSON.stringify(FAKE_FIXTURES.fit) }, finish_reason: "stop" },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        });
      }),
    );
    const req = requestFor("fit", {
      model: "openai/gpt-oss-120b",
      system: "SYSTEM TEXT",
      input: "USER TEXT",
      maxOutputTokens: 1234,
      reasoningEffort: "low",
    });
    await adapter().complete(req);

    expect(captured?.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(captured?.headers.get("content-type")).toBe("application/json");
    expect(captured?.body).toMatchObject({
      model: "openai/gpt-oss-120b",
      max_completion_tokens: 1234,
      reasoning_effort: "low",
      messages: [
        { role: "system", content: "SYSTEM TEXT" },
        { role: "user", content: "USER TEXT" },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "fit", strict: true, schema: toGroqSchema(FitResult) },
      },
    });
  });
});

describe("groq adapter responses and errors", () => {
  it("passes finish_reason length through so the client can mark the call truncated", async () => {
    server.use(
      http.post(URL, () =>
        HttpResponse.json({
          choices: [{ message: { content: '{"scor' }, finish_reason: "length" }],
          usage: { prompt_tokens: 10, completion_tokens: 1000, total_tokens: 1010 },
        }),
      ),
    );
    const response = await adapter().complete(requestFor("fit"));
    expect(response.finishReason).toBe("length");
    expect(response.usage?.totalTokens).toBe(1010);
  });

  it("reports usage as unknown (null), not zero, when the response has no usage block", async () => {
    server.use(
      http.post(URL, () =>
        HttpResponse.json({
          choices: [
            { message: { content: JSON.stringify(FAKE_FIXTURES.fit) }, finish_reason: "stop" },
          ],
        }),
      ),
    );
    const response = await adapter().complete(requestFor("fit"));
    expect(response.usage).toBeNull();
    expect(response.content).not.toBeNull();
  });

  it("maps 429 to rate_limited and reads retry-after", async () => {
    server.use(
      http.post(
        URL,
        () => new HttpResponse(null, { status: 429, headers: { "retry-after": "12" } }),
      ),
    );
    await expect(adapter().complete(requestFor("fit"))).rejects.toMatchObject({
      name: "ProviderError",
      kind: "rate_limited",
      code: "http_429",
      retryAfterSeconds: 12,
    });
  });

  it("maps 429 without a usable retry-after to null", async () => {
    server.use(
      http.post(
        URL,
        () => new HttpResponse(null, { status: 429, headers: { "retry-after": "soon" } }),
      ),
    );
    await expect(adapter().complete(requestFor("fit"))).rejects.toMatchObject({
      kind: "rate_limited",
      retryAfterSeconds: null,
    });
  });

  it("maps 5xx and other 4xx to upstream with the status in the code", async () => {
    for (const status of [500, 503, 400, 401]) {
      server.use(http.post(URL, () => new HttpResponse("nope", { status })));
      await expect(adapter().complete(requestFor("fit"))).rejects.toMatchObject({
        kind: "upstream",
        code: `http_${String(status)}`,
      });
    }
  });

  it("maps a network failure to upstream", async () => {
    server.use(http.post(URL, () => HttpResponse.error()));
    await expect(adapter().complete(requestFor("fit"))).rejects.toMatchObject({
      kind: "upstream",
      code: "network",
    });
  });

  it("maps a timeout to upstream", async () => {
    server.use(
      http.post(URL, async () => {
        await delay(1000);
        return HttpResponse.json({});
      }),
    );
    await expect(adapter().complete(requestFor("fit", { timeoutMs: 50 }))).rejects.toMatchObject({
      kind: "upstream",
      code: "timeout",
    });
  });

  it("maps an unreadable or incomplete body to upstream", async () => {
    server.use(http.post(URL, () => new HttpResponse("<html>oops</html>", { status: 200 })));
    await expect(adapter().complete(requestFor("fit"))).rejects.toMatchObject({
      code: "bad_response",
    });
    server.use(http.post(URL, () => HttpResponse.json({ choices: [] })));
    await expect(adapter().complete(requestFor("fit"))).rejects.toMatchObject({
      code: "bad_response",
    });
  });

  it("never puts the API key, the prompt or the response body into an error", async () => {
    server.use(
      http.post(URL, () => new HttpResponse(`echo ${KEY} SYSTEM-SECRET`, { status: 401 })),
    );
    const error = await adapter()
      .complete(requestFor("fit", { system: "SYSTEM-SECRET", input: "INPUT-SECRET" }))
      .then(
        () => undefined,
        (e: unknown) => e,
      );
    const text = JSON.stringify({ message: (error as Error).message, ...(error as object) });
    expect(text).not.toContain(KEY);
    expect(text).not.toContain("SYSTEM-SECRET");
    expect(text).not.toContain("INPUT-SECRET");
  });
});
