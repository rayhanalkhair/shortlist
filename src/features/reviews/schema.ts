import { z } from "zod";

export const SEVERITIES = ["high", "medium", "low"] as const;

/** AI output for the `critic` feature (spec §5). The score and lengths are bounded in code. */
export const CriticResult = z.object({
  score: z.number().int(),
  summary: z.string(),
  items: z.array(
    z.object({
      section: z.string(),
      targetRef: z.string().nullable(),
      severity: z.enum(["low", "medium", "high"]),
      issue: z.string(),
      suggestion: z.string(),
    }),
  ),
});

export type CriticResult = z.infer<typeof CriticResult>;
