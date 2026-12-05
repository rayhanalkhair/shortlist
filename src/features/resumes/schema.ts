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

export const SECTION_KINDS = ["experience", "project", "education", "certification"] as const;

const nullable = z.string().nullable();

/**
 * Stored in `resume_versions.content` (spec §5): built in code from AI text plus a snapshot of bank
 * fields, so later bank edits never change a saved version.
 */
export const ResumeDoc = z.object({
  header: z.object({
    fullName: z.string(),
    headline: nullable,
    email: nullable,
    phone: nullable,
    location: nullable,
    links: z.array(z.object({ label: z.string(), url: z.string() })),
  }),
  summary: z.string(),
  sections: z.array(
    z.object({
      kind: z.enum(SECTION_KINDS),
      items: z.array(
        z.object({
          sourceItemId: z.uuid(),
          title: z.string(),
          org: nullable,
          location: nullable,
          startDate: nullable,
          endDate: nullable,
          isCurrent: z.boolean(),
          bullets: z.array(z.object({ text: z.string(), sourceBulletIds: z.array(z.uuid()) })),
        }),
      ),
    }),
  ),
  skills: z.array(z.string()),
});

export type ResumeDoc = z.infer<typeof ResumeDoc>;
export type ResumeItem = ResumeDoc["sections"][number]["items"][number];

export const SUMMARY_MAX_CHARS = 1200;
export const BULLET_MAX_CHARS = 600;
export const SKILLS_MAX = 40;

/**
 * What a draft edit may change: the summary, which items and bullets stay, their wording, and the
 * skills. Sources, titles, employers and dates are never taken from the client; `index` points at a
 * bullet of the stored draft.
 */
export const ResumeEdit = z.object({
  summary: z.string().trim().max(SUMMARY_MAX_CHARS, "Keep the summary under 1,200 characters."),
  items: z
    .array(
      z.object({
        sourceItemId: z.uuid("Invalid id."),
        bullets: z
          .array(
            z.object({
              index: z.number().int().min(0),
              text: z
                .string()
                .trim()
                .min(1, "A bullet cannot be empty. Remove it instead.")
                .max(BULLET_MAX_CHARS, "Keep each bullet under 600 characters."),
            }),
          )
          .max(20),
      }),
    )
    .max(40),
  skills: z.array(z.string().trim().min(1).max(60)).max(SKILLS_MAX, "Keep it to 40 skills."),
});

export type ResumeEdit = z.infer<typeof ResumeEdit>;
