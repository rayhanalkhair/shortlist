/** Shared by the server and the browser (no database imports here). */
import { z } from "zod";

export const ANSWER_KEYS = [
  "salary_expectation",
  "notice_period",
  "work_authorization",
  "availability",
  "links",
  "custom",
] as const;
export type AnswerKey = (typeof ANSWER_KEYS)[number];

export const LABEL_MAX = 80;
export const TEXT_MAX = 2000;
export const ANSWERS_MAX = 50;

export const AnswerEdit = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Give the answer a name.")
    .max(LABEL_MAX, "That name is too long."),
  text: z.string().trim().min(1, "Write the answer.").max(TEXT_MAX, "That answer is too long."),
});
export type AnswerEdit = z.infer<typeof AnswerEdit>;

export const AnswerInput = AnswerEdit.extend({ key: z.enum(ANSWER_KEYS) });
export type AnswerInput = z.infer<typeof AnswerInput>;
