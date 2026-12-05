import { AI_FEATURES, AI_PROVIDER_TIMEOUT_MS } from "@/config/ai";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { createFakeAdapter } from "./adapters/fake";
import { createGroqAdapter } from "./adapters/groq";
import { finishCall } from "./calls";
import { estimateTokens } from "./estimate";
import { toGroqSchema } from "./json-schema";
import { reserveWithQuota } from "./quota";
import { ProviderError, type AiClient, type GenerateRequest, type ProviderAdapter } from "./types";

export interface CreateAiClientOptions {
  db: Db;
  /** Defaults to "groq" when an API key is given, otherwise "fake". */
  provider?: "groq" | "fake";
  apiKey?: string;
  /** In production the fake provider is used only when asked for by name. */
  production?: boolean;
}

/**
 * The only way to get an `AiClient`, and the only module allowed to import the adapters
 * (test/ai-import-guard.test.ts enforces both).
 */
export function createAiClient({
  db,
  provider,
  apiKey,
  production = false,
}: CreateAiClientOptions): AiClient {
  // A missing or mistyped key must not write fixture data into a real database. Answering with an
  // error (rather than throwing here) keeps builds and non-AI screens working.
  if (production && !provider && !apiKey) return unconfiguredClient;
  const chosen = provider ?? (apiKey ? "groq" : "fake");
  if (chosen === "groq") {
    if (!apiKey) throw new Error("The groq provider needs an API key.");
    return buildClient(createGroqAdapter({ apiKey }), db);
  }
  return buildClient(createFakeAdapter(), db);
}

const unconfiguredClient: AiClient = {
  generate: () =>
    Promise.resolve(fail("upstream", "AI is not set up on this server. The Groq key is missing.")),
};

/**
 * Wires an adapter into the call pipeline. Exported so tests can script adapter behaviour; app
 * code goes through `createAiClient`. Every call: pending row → provider → final row.
 */
export function buildClient(adapter: ProviderAdapter, db: Db): AiClient {
  return {
    async generate<T>(request: GenerateRequest<T>): Promise<Result<T>> {
      const config = AI_FEATURES[request.feature];
      const jsonSchema = toGroqSchema(request.schema);
      const estTokens = estimateTokens({
        system: request.system,
        jsonSchema,
        input: request.input,
        maxOutputTokens: config.maxOutputTokens,
      });

      // The quota guard: check the limits and write the pending row atomically. No other path.
      const reserved = await reserveWithQuota(db, {
        ownerId: request.ownerId,
        feature: request.feature,
        targetId: request.targetId ?? null,
        provider: adapter.name,
        model: config.model,
        promptVersion: request.promptVersion,
        estTokens,
      });
      if (!reserved.ok) return reserved;
      const callId = reserved.data.id;
      request.onCall?.(callId);

      const started = performance.now();
      const elapsed = () => Math.round(performance.now() - started);

      let response;
      try {
        response = await adapter.complete({
          model: config.model,
          schemaName: request.feature,
          system: request.system,
          input: request.input,
          jsonSchema,
          maxOutputTokens: config.maxOutputTokens,
          reasoningEffort: config.reasoningEffort,
          timeoutMs: AI_PROVIDER_TIMEOUT_MS,
        });
      } catch (error) {
        if (error instanceof ProviderError) {
          await finishCall(db, callId, {
            status: error.kind === "rate_limited" ? "rate_limited" : "upstream_error",
            errorCode: error.code,
            latencyMs: elapsed(),
          });
          if (error.kind === "rate_limited") {
            const wait =
              error.retryAfterSeconds === null
                ? "Try again in a minute."
                : `Try again in ${String(error.retryAfterSeconds)} seconds.`;
            return fail("limit", `The AI provider is rate limiting requests. ${wait}`);
          }
          return fail("upstream", "The AI service is unavailable right now. Try again.");
        }
        // A bug, not an expected failure: never leave the row pending, then let it surface.
        await finishCall(db, callId, {
          status: "upstream_error",
          errorCode: "internal",
          latencyMs: elapsed(),
        });
        throw error;
      }

      const common = {
        latencyMs: elapsed(),
        finishReason: response.finishReason,
        ...(response.usage && {
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          totalTokens: response.usage.totalTokens,
        }),
      };

      if (response.finishReason === "length") {
        await finishCall(db, callId, { ...common, status: "truncated" });
        return fail("truncated", "The answer was cut off. Try again with less text.");
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(response.content ?? "");
      } catch {
        await finishCall(db, callId, { ...common, status: "schema_error", errorCode: "bad_json" });
        return fail("schema", "The AI answered in an unexpected format. Try again.");
      }
      const parsed = request.schema.safeParse(parsedJson);
      if (!parsed.success) {
        await finishCall(db, callId, {
          ...common,
          status: "schema_error",
          errorCode: "schema_mismatch",
        });
        return fail("schema", "The AI answered in an unexpected format. Try again.");
      }

      await finishCall(db, callId, { ...common, status: "ok" });
      return ok(parsed.data);
    },
  };
}
