import { z } from "zod";

/** Optional text field: trimmed, empty or missing becomes null. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${String(max)} characters.`)
    .nullish()
    .transform((v) => (v === undefined || v === null || v === "" ? null : v));

const requiredText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `Keep ${label.toLowerCase()} under ${String(max)} characters.`);

/** "YYYY-MM" or "YYYY-MM-DD". The database column is a date, so a month is stored as its first day. */
const DATE = /^(\d{4})-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/;

export function toDbDate(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  const m = DATE.exec(value);
  if (!m) return null;
  const [, y = "", mo = "", d] = m;
  return `${y}-${mo}-${d ?? "01"}`;
}

const dateField = optionalText(10).refine(
  (v) => {
    if (v === null) return true;
    const db = toDbDate(v);
    if (db === null) return false;
    // Reject 2021-02-31: the date must survive a round trip.
    return new Date(`${db}T00:00:00Z`).toISOString().slice(0, 10) === db;
  },
  { error: "Use a date like 2021-03." },
);

const httpUrl = z
  .string()
  .trim()
  .max(300)
  .refine((u) => /^https?:\/\/\S+$/i.test(u), "Links must start with http:// or https://.");

export const ProfileInputSchema = z.object({
  fullName: requiredText(120, "Name"),
  headline: optionalText(160),
  email: optionalText(160),
  phone: optionalText(40),
  location: optionalText(120),
  links: z
    .array(z.object({ label: requiredText(60, "Link label"), url: httpUrl }))
    .max(10, "Keep it to 10 links.")
    .default([]),
  summary: optionalText(1200),
});

export const BulletInputSchema = z.object({
  /** Present when the bullet already exists. The service only keeps ids the item owns. */
  id: z.string().optional(),
  text: requiredText(500, "Bullet text"),
});

export const ItemKind = z.enum(["experience", "project", "education", "certification"]);

export const ItemInputSchema = z
  .object({
    kind: ItemKind,
    title: requiredText(160, "Title"),
    org: optionalText(160),
    location: optionalText(120),
    startDate: dateField,
    endDate: dateField,
    isCurrent: z.boolean().default(false),
    bullets: z.array(BulletInputSchema).max(20, "Keep it to 20 bullets.").default([]),
    tags: z.array(requiredText(40, "Tag")).max(20, "Keep it to 20 tags.").default([]),
  })
  .refine(
    (v) => {
      const start = toDbDate(v.startDate);
      const end = toDbDate(v.endDate);
      return start === null || end === null || end >= start;
    },
    { error: "The end date is before the start date.", path: ["endDate"] },
  );

export const SkillInputSchema = z.object({
  name: requiredText(60, "Skill"),
  category: optionalText(40),
});

export const IdSchema = z.object({ id: z.uuid("Invalid id.") });
export const UpdateItemSchema = z.object({ id: z.uuid("Invalid id."), item: ItemInputSchema });
export const MoveItemSchema = z.object({
  id: z.uuid("Invalid id."),
  direction: z.enum(["up", "down"]),
});
export const AddSkillsSchema = z.object({
  skills: z.array(SkillInputSchema).min(1, "Add at least one skill.").max(100),
});

/** Callers may leave optional fields out; the service fills them with null / defaults. */
export type ProfileInput = z.input<typeof ProfileInputSchema>;
export type ItemInput = z.input<typeof ItemInputSchema>;
export type SkillInput = z.input<typeof SkillInputSchema>;
export type MoveDirection = "up" | "down";
