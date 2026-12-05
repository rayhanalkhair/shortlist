import { z } from "zod";

export const PREF_ENTRY_MAX = 80;
export const PREF_LIST_MAX = 30;
const SALARY_MAX = 1_000_000_000_000;

/** Trimmed, without blanks or repeats (ignoring case). */
const list = z
  .array(z.string().trim().max(PREF_ENTRY_MAX, "Keep each entry under 80 characters."))
  .max(PREF_LIST_MAX, "Use at most 30 entries in one list.")
  .transform((values) => [
    ...new Map(values.filter(Boolean).map((v) => [v.toLowerCase(), v])).values(),
  ]);

/**
 * Digits only. `Number` would read "25.000" (twenty-five thousand in Indonesia) as 25.
 * NaN is refused by the schema with its message.
 */
export function parseSalary(typed: string): number | null {
  const value = typed.trim();
  if (value === "") return null;
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

export const PrefsInput = z
  .object({
    targetTitles: list,
    locations: list,
    remoteOk: z.boolean(),
    minSalary: z
      .number("Use digits only for the salary.")
      .int("Use a whole number for the salary.")
      .min(0, "The salary cannot be negative.")
      .max(SALARY_MAX, "That salary is too large.")
      .nullable(),
    minSalaryCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Use a three-letter currency code, like IDR.")
      .nullable(),
    excludeKeywords: list,
  })
  .refine((v) => (v.minSalary === null) === (v.minSalaryCurrency === null), {
    error: "Give both a salary and a currency, or leave both empty.",
  });

export type PrefsValues = z.output<typeof PrefsInput>;
