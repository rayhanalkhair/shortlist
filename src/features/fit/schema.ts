import { z } from "zod";

/** A prompt alias such as "i3" (item) or "i3.b2" (bullet); mapped back to ids in code. */
export const Alias = z.string();

/** AI output for the `fit` feature. The score is clamped to 0..100 in code. */
export const FitResult = z.object({
  score: z.number().int(),
  verdict: z.enum(["strong", "possible", "stretch", "skip"]),
  requirements: z.array(
    z.object({
      text: z.string(),
      kind: z.enum(["must", "nice"]),
      status: z.enum(["met", "partial", "missing"]),
      evidence: z.array(Alias),
      note: z.string().nullable(),
    }),
  ),
  relevantItems: z.array(Alias),
  summary: z.string(),
});

export type FitResult = z.infer<typeof FitResult>;
