import type { Bank } from "@/features/profile/service";
import type { OutlineItem } from "@/features/resumes/outline";
import type { ResumeDoc } from "@/features/resumes/schema";
import { fail, ok, type Result } from "@/lib/result";
import {
  CLOSING_MAX_CHARS,
  GREETING_MAX_CHARS,
  PARAGRAPH_MAX_CHARS,
  PARAGRAPHS_MAX,
  type CoverLetterDoc,
  type CoverLetterResult,
} from "./schema";

const oneLine = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The part of a frozen resume the profile still has: an entry or bullet removed since cannot back a
 * letter, so the model does not see it.
 */
export function stillBacked(doc: ResumeDoc, bank: Bank): ResumeDoc {
  const items = new Map(bank.items.map((i) => [i.id, new Set(i.bullets.map((b) => b.id))]));
  return {
    ...doc,
    sections: doc.sections.map((section) => ({
      kind: section.kind,
      items: section.items.flatMap((item) => {
        const ids = items.get(item.sourceItemId);
        if (!ids) return [];
        return [
          {
            ...item,
            bullets: item.bullets.filter((b) => b.sourceBulletIds.every((id) => ids.has(id))),
          },
        ];
      }),
    })),
  };
}

/** The contact block of a letter, copied from the profile. */
export function letterHeader(bank: Bank): CoverLetterDoc["header"] | null {
  const p = bank.profile;
  if (!p) return null;
  const { fullName, email, phone, location, links } = p;
  return { fullName, email, phone, location, links };
}

const UNKNOWN = "The AI referred to resume entries that do not exist. Try again.";

/**
 * "i2.b1" is a bullet of the resume as shown; it stands for the bank bullets that bullet was written
 * from. An id that was never shown refuses the whole answer.
 */
function sourceIds(alias: string, items: OutlineItem[]): string[] | null {
  const match = /^(i\d+)(?:\.b([1-9]\d*))?$/.exec(alias.trim());
  const entry = items.find((e) => e.alias === match?.[1]);
  if (!entry) return null;
  if (!match?.[2]) return [entry.item.sourceItemId];
  return entry.bullets[Number(match[2]) - 1]?.sourceBulletIds ?? null;
}

/** Turn the model's answer into the stored letter. */
export function buildLetter(
  answer: CoverLetterResult,
  items: OutlineItem[],
  bank: Bank,
): Result<CoverLetterDoc> {
  const header = letterHeader(bank);
  if (!header) return fail("validation", "Add your name to your profile first.");
  const paragraphs: CoverLetterDoc["paragraphs"] = [];
  for (const paragraph of answer.paragraphs) {
    const ids: string[] = [];
    for (const alias of paragraph.sources) {
      const found = sourceIds(alias, items);
      if (!found) return fail("schema", UNKNOWN);
      ids.push(...found);
    }
    const text = oneLine(paragraph.text, PARAGRAPH_MAX_CHARS);
    if (text) paragraphs.push({ text, sourceIds: [...new Set(ids)] });
  }
  const greeting = oneLine(answer.greeting, GREETING_MAX_CHARS);
  const closing = oneLine(answer.closing, CLOSING_MAX_CHARS);
  if (!greeting || !closing || paragraphs.length === 0) {
    return fail("schema", "The AI left part of the letter empty. Try again.");
  }
  return ok({ header, greeting, paragraphs: paragraphs.slice(0, PARAGRAPHS_MAX), closing });
}
