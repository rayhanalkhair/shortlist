import { z } from "zod";

export const LINK_DAYS = 14;
export const LABEL_MAX = 80;
export const NAME_MAX = 80;
export const COMMENT_MAX = 2000;
/** Per link, over all its reviews (spec §12). */
export const REVIEWS_PER_LINK = 3;
export const COMMENTS_PER_LINK = 50;

/** What a comment can be about: the parts of the resume, or the whole of it. */
export const SHARE_SECTIONS = [
  "general",
  "summary",
  "experience",
  "project",
  "education",
  "certification",
  "skills",
] as const;
export type ShareSection = (typeof SHARE_SECTIONS)[number];

/**
 * Control characters other than a line break or tab are dropped (Postgres refuses NUL outright), and
 * so are text direction overrides, which could disguise what a visitor typed.
 */
const clean = (value: string) =>
  value
    .replace(/\p{Cc}/gu, (c) => (c === "\n" || c === "\t" ? c : ""))
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
    .trim();

const typed = (max: number, empty: string, long: string) =>
  z
    .string()
    .max(max * 2, long)
    .transform(clean)
    .pipe(z.string().min(1, empty).max(max, long));

export const ShareLinkInput = z.object({
  versionId: z.uuid("Invalid id."),
  label: typed(LABEL_MAX, "Give the link a label.", "Keep the label under 80 characters."),
  showContact: z.boolean(),
});
export type ShareLinkInput = z.infer<typeof ShareLinkInput>;

export const GuestReview = z.object({
  name: typed(NAME_MAX, "Enter your name first.", "Keep your name under 80 characters."),
  comments: z
    .array(
      z.object({
        section: z.enum(SHARE_SECTIONS, "Choose a section."),
        text: typed(
          COMMENT_MAX,
          "Write a comment first.",
          "Keep each comment under 2,000 characters.",
        ),
      }),
    )
    .min(1, "Add at least one comment.")
    .max(COMMENTS_PER_LINK, "A review takes at most 50 comments."),
});
export type GuestReview = z.infer<typeof GuestReview>;
