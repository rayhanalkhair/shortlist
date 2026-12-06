import {
  AI_FEATURES,
  AI_PROVIDER_TIMEOUT_MS,
  AUDIO_LIMITS,
  AUDIO_MODELS,
  TTS_VOICE,
} from "@/config/ai";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { createFakeAdapter } from "./adapters/fake";
import { createGroqAdapter } from "./adapters/groq";
import { finishCall } from "./calls";
import { estimateTokens } from "./estimate";
import { toGroqSchema } from "./json-schema";
import { hasSpeech, sniffAudio } from "./audio";
import { reserveAudioWithQuota, reserveWithQuota } from "./quota";
import {
  ProviderError,
  type FullAiClient,
  type GenerateRequest,
  type ProviderAdapter,
  type SpeakRequest,
  type Speech,
  type TranscribeRequest,
  type Transcript,
} from "./types";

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
}: CreateAiClientOptions): FullAiClient {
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

const unconfigured = () => Promise.resolve(fail("upstream", "AI is not set up on this server."));

const unconfiguredClient: FullAiClient = {
  generate: unconfigured,
  transcribe: unconfigured,
  speak: unconfigured,
};

const VOICE_DOWN = "Voice is unavailable right now. You can type instead.";
const audioSeconds = (value: number) => Math.max(1, Math.ceil(value));

/** Maps a failed provider call to the row's final state and the person's message. */
async function failAudio(
  db: Db,
  callId: string,
  error: unknown,
  latencyMs: number,
): Promise<Result<never>> {
  if (!(error instanceof ProviderError)) {
    await finishCall(db, callId, { status: "upstream_error", errorCode: "internal", latencyMs });
    throw error;
  }
  await finishCall(db, callId, {
    status: error.kind === "rate_limited" ? "rate_limited" : "upstream_error",
    errorCode: error.code,
    latencyMs,
  });
  return error.kind === "rate_limited"
    ? fail("limit", "The voice service is rate limiting requests. Try again in a minute, or type.")
    : fail("upstream", VOICE_DOWN);
}

/**
 * Wires an adapter into the call pipeline. Exported so tests can script adapter behaviour; app
 * code goes through `createAiClient`. Every call: pending row → provider → final row.
 */
export function buildClient(adapter: ProviderAdapter, db: Db): FullAiClient {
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

    /**
     * Speech to text. The recording lives in memory for this call only: it is never written to
     * disk or to the database, and only its length is recorded.
     */
    async transcribe(request: TranscribeRequest): Promise<Result<Transcript>> {
      const sniffed = sniffAudio(request.audio);
      if (!sniffed || sniffed.container !== request.container) {
        return fail("validation", "That is not a recording the app can read.");
      }
      if (
        request.audio.length >
        request.clientSeconds * AUDIO_LIMITS.maxBytesPerSecond + AUDIO_LIMITS.overheadBytes
      ) {
        return fail(
          "validation",
          "That recording is larger than its length allows. Record it again.",
        );
      }
      if (!adapter.transcribe) return fail("upstream", VOICE_DOWN);
      const reserved = await reserveAudioWithQuota(db, {
        ownerId: request.ownerId,
        feature: "stt",
        targetId: request.targetId,
        provider: adapter.name,
        model: AUDIO_MODELS.stt,
        promptVersion: "stt-v1",
        estTokens: 0,
        audioSeconds: audioSeconds(request.clientSeconds),
      });
      if (!reserved.ok) return reserved;
      const callId = reserved.data.id;
      const started = performance.now();
      const elapsed = () => Math.round(performance.now() - started);

      let heard;
      try {
        heard = await adapter.transcribe({
          model: AUDIO_MODELS.stt,
          audio: request.audio,
          fileName: sniffed.fileName,
          contentType: sniffed.contentType,
          timeoutMs: AI_PROVIDER_TIMEOUT_MS,
        });
      } catch (error) {
        return failAudio(db, callId, error, elapsed());
      }
      // Whisper's own length must also fit; a client that under-reports is caught here.
      const measured = heard.seconds ?? request.clientSeconds;
      await finishCall(db, callId, {
        status: "ok",
        latencyMs: elapsed(),
        // With no length from Whisper the claim cannot be trusted: count the most an answer may be.
        audioSeconds: audioSeconds(heard.seconds ?? AUDIO_LIMITS.maxAnswerSeconds),
      });
      if (measured > AUDIO_LIMITS.maxAnswerSeconds) {
        return fail("validation", "That recording is too long. Keep an answer under two minutes.");
      }
      const text = heard.text.trim();
      if (!hasSpeech(text)) {
        return fail("validation", "No speech was heard. Check the microphone and try again.");
      }
      return ok({ text, seconds: measured });
    },

    /** Text to speech for a question the server loaded itself. The audio streams, unstored. */
    async speak(request: SpeakRequest): Promise<Result<Speech>> {
      const text = request.text.trim();
      if (!text || text.length > AUDIO_LIMITS.tts.maxInputChars) {
        return fail("validation", "This question is shown as text only.");
      }
      if (!adapter.speak) return fail("upstream", VOICE_DOWN);
      const reserved = await reserveAudioWithQuota(db, {
        ownerId: request.ownerId,
        feature: "tts",
        targetId: request.targetId,
        provider: adapter.name,
        model: AUDIO_MODELS.tts,
        promptVersion: "tts-v1",
        estTokens: 0,
        audioSeconds: audioSeconds(text.length / AUDIO_LIMITS.tts.charsPerSecond),
      });
      if (!reserved.ok) return reserved;
      const callId = reserved.data.id;
      const started = performance.now();
      try {
        const speech = await adapter.speak({
          model: AUDIO_MODELS.tts,
          voice: TTS_VOICE,
          text,
          timeoutMs: AI_PROVIDER_TIMEOUT_MS,
        });
        await finishCall(db, callId, {
          status: "ok",
          latencyMs: Math.round(performance.now() - started),
          audioSeconds: audioSeconds(text.length / AUDIO_LIMITS.tts.charsPerSecond),
        });
        return ok(speech);
      } catch (error) {
        return failAudio(db, callId, error, Math.round(performance.now() - started));
      }
    },
  };
}
