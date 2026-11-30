import {
  ProviderError,
  type ProviderAdapter,
  type ProviderRequest,
  type ProviderResponse,
} from "../types";

export interface GroqOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

interface GroqCompletion {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

/**
 * Groq via its OpenAI-compatible chat completions endpoint, with strict JSON-schema output.
 * Only `createAiClient` may import this module (a test enforces it).
 * Errors carry short codes and generic messages: never the key, the prompt or the response body.
 */
export function createGroqAdapter({
  apiKey,
  baseUrl = "https://api.groq.com",
  fetchImpl = fetch,
}: GroqOptions): ProviderAdapter {
  return {
    name: "groq",
    async complete(request: ProviderRequest): Promise<ProviderResponse> {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/openai/v1/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: request.model,
            max_completion_tokens: request.maxOutputTokens,
            reasoning_effort: request.reasoningEffort,
            messages: [
              { role: "system", content: request.system },
              { role: "user", content: request.input },
            ],
            response_format: {
              type: "json_schema",
              json_schema: { name: request.schemaName, strict: true, schema: request.jsonSchema },
            },
          }),
          signal: AbortSignal.timeout(request.timeoutMs),
        });
      } catch (error) {
        const timedOut = error instanceof DOMException && error.name === "TimeoutError";
        throw new ProviderError(
          "upstream",
          timedOut ? "timeout" : "network",
          timedOut
            ? "The AI provider took too long to answer."
            : "Could not reach the AI provider.",
        );
      }

      if (response.status === 429) {
        const header = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
        throw new ProviderError(
          "rate_limited",
          "http_429",
          "The AI provider is rate limiting requests.",
          Number.isFinite(header) && header >= 0 ? header : null,
        );
      }
      if (!response.ok) {
        throw new ProviderError(
          "upstream",
          `http_${String(response.status)}`,
          `The AI provider answered with an error (HTTP ${String(response.status)}).`,
        );
      }

      let body: GroqCompletion;
      try {
        body = (await response.json()) as GroqCompletion;
      } catch {
        throw new ProviderError(
          "upstream",
          "bad_response",
          "The AI provider sent an unreadable answer.",
        );
      }
      const choice = body.choices?.[0];
      if (!choice?.finish_reason) {
        throw new ProviderError(
          "upstream",
          "bad_response",
          "The AI provider sent an unreadable answer.",
        );
      }
      const u = body.usage;
      const hasUsage =
        u !== undefined && Number.isFinite(u.prompt_tokens) && Number.isFinite(u.completion_tokens);
      const input = u?.prompt_tokens ?? 0;
      const output = u?.completion_tokens ?? 0;
      return {
        content: choice.message?.content ?? null,
        finishReason: choice.finish_reason,
        // No usage block means "unknown", never "zero": the guard then counts the estimate.
        usage: hasUsage
          ? {
              inputTokens: input,
              outputTokens: output,
              totalTokens: u.total_tokens ?? input + output,
            }
          : null,
      };
    },
  };
}
