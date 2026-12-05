import { CHARS_PER_TOKEN } from "../estimate";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderRequest,
  type ProviderResponse,
} from "../types";
import { FAKE_FIXTURES } from "./fixtures";

export const FAKE_FAILURE_MARKER = "[[fake:error]]";

/**
 * Deterministic stand-in for a real provider: returns a fixed, schema-valid answer per feature.
 * Default whenever no API key is set. Only `createAiClient` may import this module.
 */
export function createFakeAdapter(
  fixtures: Record<string, unknown> = FAKE_FIXTURES,
): ProviderAdapter {
  return {
    name: "fake",
    complete(request: ProviderRequest): Promise<ProviderResponse> {
      // Lets a test or a local run see the failure path: put this marker in the pasted text.
      if (request.input.includes(FAKE_FAILURE_MARKER)) {
        return Promise.reject(new ProviderError("upstream", "forced", "Forced by the marker."));
      }
      const fixture = fixtures[request.schemaName];
      if (fixture === undefined) {
        return Promise.reject(
          new ProviderError(
            "upstream",
            "no_fixture",
            `The fake provider has no answer for "${request.schemaName}".`,
          ),
        );
      }
      const content = JSON.stringify(fixture);
      const inputTokens = Math.ceil(
        (request.system.length + request.input.length) / CHARS_PER_TOKEN,
      );
      const outputTokens = Math.ceil(content.length / CHARS_PER_TOKEN);
      return Promise.resolve({
        content,
        finishReason: "stop",
        usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
      });
    },
  };
}
