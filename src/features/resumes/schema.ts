import { z } from "zod";
import { Alias } from "../fit/schema.ts";

/** AI output for the `tailor` feature. Items and sources are aliases; the verifier checks them. */
export const TailorResult = z.object({
  summary: z.string(),
  items: z.array(
    z.object({
      item: Alias,
      bullets: z.array(z.object({ text: z.string(), sources: z.array(Alias) })),
    }),
  ),
  skills: z.array(z.string()),
  omittedGaps: z.array(z.string()),
});

export type TailorResult = z.infer<typeof TailorResult>;
