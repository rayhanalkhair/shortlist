import { z } from "zod";
import { Alias } from "../../fit/schema.ts";

export const QUESTION_KINDS = ["behavioral", "technical", "role", "company"] as const;
export const QUESTIONS_MIN = 10;
export const QUESTIONS_MAX = 15;

/**
 * AI output for the `questions` feature (spec §10.1). `stories` and `gap` are aliases of what was
 * shown; `gap` is how a fit gap is matched to its question.
 */
export const QuestionsResult = z.object({
  questions: z.array(
    z.object({
      text: z.string(),
      kind: z.enum(QUESTION_KINDS),
      why: z.string(),
      stories: z.array(Alias),
      gap: Alias.nullable(),
    }),
  ),
});

export type QuestionsResult = z.infer<typeof QuestionsResult>;

const stored = z.object({
  text: z.string(),
  kind: z.enum(QUESTION_KINDS),
  why: z.string(),
  storyIds: z.array(z.string()),
  gap: z.string().nullable(),
});

/** What `interview_question_sets.questions` holds once written. */
export const StoredQuestions = z.array(stored);
