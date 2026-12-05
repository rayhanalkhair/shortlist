import { z } from "zod";

/** `link` is an alias from the text; the address itself never reaches the model. */
export const LeadExtractResult = z.object({
  leads: z.array(
    z.object({
      link: z.string(),
      title: z.string(),
      company: z.string().nullable(),
      location: z.string().nullable(),
    }),
  ),
});
export type LeadExtractResult = z.infer<typeof LeadExtractResult>;
