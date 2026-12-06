import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

export const aiCallStatus = pgEnum("ai_call_status", [
  "pending",
  "ok",
  "schema_error",
  "truncated",
  "rate_limited",
  "upstream_error",
  "blocked_quota",
]);

/**
 * Features allowed in `ai_calls.feature`. Later phases add features by replacing the CHECK in their
 * own migration (a text column plus CHECK avoids enum ALTER hazards).
 */
export const AI_FEATURE_NAMES = [
  "import",
  "parse_job",
  "fit",
  "tailor",
  "critic",
  "cover_letter",
  "star_draft",
  "questions",
  "mock_turn",
  "mock_summary",
  "lead_extract",
  "triage",
  "why_answers",
  "stt",
  "tts",
] as const;

export type AiFeature = (typeof AI_FEATURE_NAMES)[number];

/** Speech to text and text to speech: metered in seconds of audio, not tokens (spec §5, §10.4). */
export type AudioFeature = "stt" | "tts";

/** Features that go through the chat completions endpoint. */
export type TextAiFeature = Exclude<AiFeature, AudioFeature>;

const featureList = sql.raw(AI_FEATURE_NAMES.map((f) => `'${f}'`).join(", "));

export const aiCalls = pgTable(
  "ai_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    feature: text("feature").notNull(),
    /** The job, version, turn or email the call is for; drives the one-pending-call rule. */
    targetId: uuid("target_id"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    estTokens: integer("est_tokens").notNull(),
    /**
     * Seconds of audio, for `stt` and `tts` only: the estimate while pending, the measured value
     * once finished. Null for text features.
     */
    audioSeconds: integer("audio_seconds"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    totalTokens: integer("total_tokens"),
    latencyMs: integer("latency_ms"),
    finishReason: text("finish_reason"),
    status: aiCallStatus("status").notNull().default("pending"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    check("ai_calls_feature_check", sql`${t.feature} in (${featureList})`),
    check("ai_calls_audio_seconds_check", sql`${t.audioSeconds} is null or ${t.audioSeconds} >= 0`),
    index("ai_calls_model_created_idx").on(t.model, t.createdAt),
    // One pending call per owner + feature + target: the DB-level claim.
    uniqueIndex("ai_calls_pending_claim")
      .on(t.ownerId, t.feature, t.targetId)
      .where(sql`${t.status} = 'pending' and ${t.targetId} is not null`),
  ],
);
