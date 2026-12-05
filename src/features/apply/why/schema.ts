/** Shared by the server and the browser (no database imports here). */
import { z } from "zod";

export const WHY_KEYS = ["why_company", "why_role"] as const;
export type WhyKey = (typeof WHY_KEYS)[number];

export const WHY_MAX_CHARS = 900;

const Answer = z.object({ text: z.string(), sources: z.array(z.string()) });
export const WhyAnswersResult = z.object({ whyCompany: Answer, whyRole: Answer });
export type WhyAnswersResult = z.infer<typeof WhyAnswersResult>;

export const WhyEdit = z
  .string()
  .trim()
  .min(1, "Write the answer.")
  .max(WHY_MAX_CHARS, "That answer is too long.");
