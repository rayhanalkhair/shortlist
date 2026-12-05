import type { z } from "zod";
import type { ReasoningEffort } from "@/config/ai";
import type { AiFeature } from "@/lib/db/schema/ai-calls";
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

export interface ProviderAdapter {
  readonly name: "groq" | "fake";
  complete(request: ProviderRequest): Promise<ProviderResponse>;
}

export interface GenerateRequest<T> {
  feature: AiFeature;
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

/** The only way features talk to an AI provider. Get one from `createAiClient`. */
export interface AiClient {
  generate<T>(request: GenerateRequest<T>): Promise<Result<T>>;
}
