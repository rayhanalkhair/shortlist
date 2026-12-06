import { CHARS_PER_TOKEN } from "../estimate";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderRequest,
  type ProviderResponse,
  type SpeakProviderRequest,
  type SpeakProviderResponse,
  type TranscribeProviderRequest,
  type TranscribeProviderResponse,
} from "../types";
import { FAKE_FIXTURES } from "./fixtures";

export const FAKE_FAILURE_MARKER = "[[fake:error]]";

/** What the fake transcriber hears, whatever it is given (invented). */
export const FAKE_TRANSCRIPT =
  "At my last job I cut the report page load time from nine seconds to two by caching the slowest query.";

/** Half a second of silence as WAV: enough for a browser to play, nothing to reveal. */
export function silentWav(): Uint8Array {
  const rate = 8000;
  const samples = rate / 2;
  const out = new Uint8Array(44 + samples * 2);
  const v = new DataView(out.buffer);
  const tag = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  tag(0, "RIFF");
  v.setUint32(4, 36 + samples * 2, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, samples * 2, true);
  return out;
}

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
    transcribe(request: TranscribeProviderRequest): Promise<TranscribeProviderResponse> {
      // The marker cannot be spoken, so a forced failure is keyed on the file name.
      if (request.fileName.includes("fake-error")) {
        return Promise.reject(new ProviderError("upstream", "forced", "Forced by the file name."));
      }
      return Promise.resolve({ text: FAKE_TRANSCRIPT, seconds: 1 });
    },
    speak(request: SpeakProviderRequest): Promise<SpeakProviderResponse> {
      if (request.text.includes(FAKE_FAILURE_MARKER)) {
        return Promise.reject(new ProviderError("upstream", "forced", "Forced by the marker."));
      }
      const bytes = silentWav();
      return Promise.resolve({
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        contentType: "audio/wav",
      });
    },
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
