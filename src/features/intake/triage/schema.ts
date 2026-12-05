import { z } from "zod";

/** `lead` is an alias. The score is clamped and the reason cut in code. */
export const TriageResult = z.object({
  results: z.array(z.object({ lead: z.string(), score: z.number(), reason: z.string() })),
});
export type TriageResult = z.infer<typeof TriageResult>;
