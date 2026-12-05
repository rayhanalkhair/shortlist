import { z } from "zod";
import { Alias } from "../../fit/schema.ts";

export const TITLE_MAX_CHARS = 120;
export const PART_MAX_CHARS = 900;
export const NOTE_MAX_CHARS = 500;
/** More items than this and the request does not fit the budget with their bullets whole. */
export const STORY_ITEMS_MAX = 5;

const part = z
  .string()
  .trim()
  .max(PART_MAX_CHARS, `Keep each part under ${String(PART_MAX_CHARS)} characters.`);

const itemIds = z
  .array(z.uuid("Invalid id."))
  .max(STORY_ITEMS_MAX, `Link ${String(STORY_ITEMS_MAX)} entries at most.`)
  .transform((ids) => [...new Set(ids)]);

/** What the person writes or edits. */
export const StoryInput = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Give the story a title.")
      .max(TITLE_MAX_CHARS, `Keep the title under ${String(TITLE_MAX_CHARS)} characters.`),
    situation: part,
    task: part,
    action: part,
    result: part,
    tags: z.array(z.string().trim().min(1).max(40)).max(8, "Keep it to 8 tags."),
    itemIds,
  })
  .refine((s) => [s.situation, s.task, s.action, s.result].some(Boolean), {
    error: "Write at least one part of the story.",
  });

export type StoryInput = z.input<typeof StoryInput>;

export const DraftInput = z.object({
  itemIds: itemIds.refine((ids) => ids.length > 0, "Pick at least one entry."),
  note: z
    .string()
    .trim()
    .max(NOTE_MAX_CHARS, `Keep the note under ${String(NOTE_MAX_CHARS)} characters.`),
});

export type DraftInput = z.input<typeof DraftInput>;

/** AI output for the `star_draft` feature (spec §10.1). Sources are aliases of the chosen items. */
export const StarDraftResult = z.object({
  title: z.string(),
  situation: z.string(),
  task: z.string(),
  action: z.string(),
  result: z.string(),
  sources: z.array(Alias),
});

export type StarDraftResult = z.infer<typeof StarDraftResult>;
