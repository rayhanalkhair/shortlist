import type { z } from "zod";
import type { ReasoningEffort } from "@/config/ai";
import type { TextAiFeature } from "@/lib/db/schema/ai-calls";
import type { Result } from "@/lib/result";

/** What a provider adapter is asked to do. Provider-neutral. */
export interface ProviderRequest {
  model: string;
  /** Names the response format; the feature name. */
  schemaName: string;
  system: string;
  input: string;
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  reasoningEffort: ReasoningEffort;
  timeoutMs: number;
}

export interface ProviderUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ProviderResponse {
  content: string | null;
  /** "stop" on a normal finish, "length" when the output was cut off. */
  finishReason: string;
  /** Null when the provider sent no usage block; the quota guard then keeps the estimate. */
  usage: ProviderUsage | null;
}

/** Thrown by adapters for expected failures; anything else thrown is a bug. */
export class ProviderError extends Error {
  constructor(
    readonly kind: "rate_limited" | "upstream",
    /** Short machine code stored in `ai_calls.error_code`. Never contains secrets. */
    readonly code: string,
    message: string,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface TranscribeProviderRequest {
  model: string;
  audio: Uint8Array;
  /** A file name with the right extension: the provider reads the container from it. */
  fileName: string;
  contentType: string;
  timeoutMs: number;
}

export interface TranscribeProviderResponse {
  text: string;
  /** The length Whisper measured, in seconds; null when the provider did not say. */
  seconds: number | null;
}

export interface SpeakProviderRequest {
  model: string;
  voice: string;
  text: string;
  timeoutMs: number;
}

export interface SpeakProviderResponse {
  /** The audio as it arrives. It is never written to disk. */
  body: ReadableStream<Uint8Array>;
  contentType: string;
}

export interface ProviderAdapter {
  readonly name: "groq" | "fake";
  complete(request: ProviderRequest): Promise<ProviderResponse>;
  /** Absent on an adapter that cannot do audio: the client then reports the service as down. */
  transcribe?(request: TranscribeProviderRequest): Promise<TranscribeProviderResponse>;
  speak?(request: SpeakProviderRequest): Promise<SpeakProviderResponse>;
}

export interface GenerateRequest<T> {
  feature: TextAiFeature;
  ownerId: string;
  /** The job, version, turn or email the call is for; at most one pending call per feature + target. */
  targetId?: string | null;
  /** The feature's `PROMPT_VERSION`. */
  promptVersion: string;
  system: string;
  input: string;
  schema: z.ZodType<T>;
  /** Receives the id of this call's `ai_calls` row, once the quota guard has written it. */
  onCall?: (callId: string) => void;
}

export interface TranscribeRequest {
  ownerId: string;
  /** The mock session: at most one transcription at a time per session. */
  targetId: string;
  audio: Uint8Array;
  /** One of the containers `sniffAudio` accepts. */
  container: "webm" | "ogg" | "mp4";
  /** What the browser said the recording lasted, in seconds. Already checked against the cap. */
  clientSeconds: number;
}

export interface Transcript {
  text: string;
  /** Whisper's own measure, which both numbers must agree with (spec �10.4). */
  seconds: number;
}

export interface SpeakRequest {
  ownerId: string;
  /** The question being spoken: the owner, feature and target pending rule. */
  targetId: string;
  /** Text the server loaded from its own database. Never taken from a client. */
  text: string;
}

export interface Speech {
  body: ReadableStream<Uint8Array>;
  contentType: string;
}

/** The only way features talk to an AI provider. Get one from `createAiClient`. */
export interface AiClient {
  generate<T>(request: GenerateRequest<T>): Promise<Result<T>>;
}

/** Voice: kept apart so text features, and their test doubles, need not know about audio. */
export interface AudioClient {
  transcribe(request: TranscribeRequest): Promise<Result<Transcript>>;
  speak(request: SpeakRequest): Promise<Result<Speech>>;
}

/** What `getAiClient()` returns: text and voice, both behind the quota guard. */
export type FullAiClient = AiClient & AudioClient;
