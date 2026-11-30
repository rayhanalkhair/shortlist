import { z } from "zod";

const Requirement = z.object({ text: z.string(), skill: z.string().nullable() });

/**
 * AI output for the `parse_job` feature.
 * In code, after parsing: a flag whose evidence is not a normalised substring of the post is
 * dropped; quality is derived (any high → avoid, any medium → caution, else ok); a currency that
 * is not ISO 4217 becomes null.
 */
export const JobParse = z.object({
  title: z.string(),
  company: z.string().nullable(),
  location: z.string().nullable(),
  workMode: z.enum(["remote", "hybrid", "onsite", "unknown"]),
  employmentType: z.string().nullable(),
  seniority: z.string().nullable(),
  salary: z.object({
    min: z.number().nullable(),
    max: z.number().nullable(),
    currency: z.string().nullable(),
    period: z.enum(["year", "month", "hour"]).nullable(),
  }),
  language: z.enum(["en", "id", "other"]),
  mustHaves: z.array(Requirement),
  niceToHaves: z.array(Requirement),
  responsibilities: z.array(z.string()),
  redFlags: z.array(
    z.object({
      code: z.enum([
        "upfront_fee",
        "off_platform_contact",
        "unrealistic_pay",
        "vague_role",
        "no_company",
        "personal_data_request",
        "mismatched_seniority",
        "other",
      ]),
      severity: z.enum(["low", "medium", "high"]),
      evidence: z.string(),
    }),
  ),
});

export type JobParse = z.infer<typeof JobParse>;
