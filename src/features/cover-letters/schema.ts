import { z } from "zod";
import { Alias } from "../fit/schema.ts";

/** AI output for the `cover_letter` feature (spec §5). Sources are aliases of the resume. */
export const CoverLetterResult = z.object({
  greeting: z.string(),
  paragraphs: z.array(z.object({ text: z.string(), sources: z.array(Alias) })),
  closing: z.string(),
});

export type CoverLetterResult = z.infer<typeof CoverLetterResult>;

export const GREETING_MAX_CHARS = 120;
export const PARAGRAPH_MAX_CHARS = 900;
export const PARAGRAPHS_MAX = 6;
export const CLOSING_MAX_CHARS = 200;

const nullable = z.string().nullable();

/** Stored in `cover_letters.content`: built in code from the AI's wording and bank ids. */
export const CoverLetterDoc = z.object({
  header: z.object({
    fullName: z.string(),
    email: nullable,
    phone: nullable,
    location: nullable,
    links: z.array(z.object({ label: z.string(), url: z.string() })),
  }),
  greeting: z.string(),
  paragraphs: z.array(z.object({ text: z.string(), sourceIds: z.array(z.uuid()) })),
  closing: z.string(),
});

export type CoverLetterDoc = z.infer<typeof CoverLetterDoc>;

const line = (max: number, empty: string) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .max(max, `Keep this under ${String(max)} characters.`);

/** What a draft edit may change. Sources stay with their paragraph; `index` points at one. */
export const LetterEdit = z.object({
  greeting: line(GREETING_MAX_CHARS, "The greeting cannot be empty."),
  paragraphs: z
    .array(
      z.object({
        index: z.number().int().min(0),
        text: line(PARAGRAPH_MAX_CHARS, "A paragraph cannot be empty. Remove it instead."),
      }),
    )
    .min(1, "Keep at least one paragraph.")
    .max(PARAGRAPHS_MAX),
  closing: line(CLOSING_MAX_CHARS, "The closing cannot be empty."),
});

export type LetterEdit = z.infer<typeof LetterEdit>;
