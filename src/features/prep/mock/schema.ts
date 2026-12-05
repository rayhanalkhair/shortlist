import { z } from "zod";
import { Alias } from "../../fit/schema.ts";

export const ANSWER_MAX_CHARS = 3000;

/** AI output for the `mock_turn` feature (spec §10.1). Scores are clamped in code. */
export const MockTurnResult = z.object({
  feedback: z.object({
    structure: z.number().int(),
    specificity: z.number().int(),
    length: z.enum(["short", "ok", "long"]),
    strengths: z.array(z.string()),
    fixes: z.array(z.string()),
    suggestedStory: Alias.nullable(),
    rewriteHint: z.string(),
  }),
  followUp: z.string().nullable(),
});

export type MockTurnResult = z.infer<typeof MockTurnResult>;

/** AI output for the `mock_summary` feature (spec §10.1). */
export const MockSummaryResult = z.object({
  overall: z.string(),
  top3Fixes: z.array(z.string()),
  readiness: z.enum(["low", "medium", "high"]),
});

export type MockSummaryResult = z.infer<typeof MockSummaryResult>;

export const AnswerInput = z.object({
  sessionId: z.uuid("Invalid id."),
  seq: z.number().int().positive(),
  answer: z
    .string()
    .trim()
    .min(1, "Write your answer first.")
    .max(ANSWER_MAX_CHARS, `Keep the answer under ${String(ANSWER_MAX_CHARS)} characters.`),
});

export type AnswerInput = z.input<typeof AnswerInput>;
