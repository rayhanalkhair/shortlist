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
 * A fixture may only name what it was shown. A mock turn suggests the first listed story, if any.
 * Triage answers for every opening it was shown. The questions fixture names no gap without one, and links a listed story to its first question.
 */
function matched(request: ProviderRequest, fixture: unknown): unknown {
  if (request.schemaName === "mock_turn" && fixture === FAKE_FIXTURES.mock_turn) {
    const { feedback, followUp } = FAKE_FIXTURES.mock_turn;
    const suggestedStory = request.input.includes("\ns1: ") ? "s1" : null;
    return { feedback: { ...feedback, suggestedStory }, followUp };
  }
  if (request.schemaName === "triage" && fixture === FAKE_FIXTURES.triage) {
    const [first] = FAKE_FIXTURES.triage.results;
    const shown = [...request.input.matchAll(/^(j\d+): /gm)].map((m) => m[1]);
    return { results: shown.map((lead) => ({ ...first, lead })) };
  }
  if (request.schemaName !== "questions" || fixture !== FAKE_FIXTURES.questions) return fixture;
  const gapShown = request.input.includes("\ng1: ");
  const storyShown = request.input.includes("\ns1: ");
  return {
    questions: FAKE_FIXTURES.questions.questions.map((q, i) => ({
      ...q,
      gap: gapShown ? q.gap : null,
      stories: storyShown && i === 0 ? ["s1"] : [],
    })),
  };
}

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
      const content = JSON.stringify(matched(request, fixture));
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
