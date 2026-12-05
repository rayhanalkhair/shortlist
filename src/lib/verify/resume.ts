import type { ResumeDoc } from "@/features/resumes/schema";
import { bankVocabulary, linkList, type VerifyBank } from "./bank";
import { createCheck, type Verdict } from "./text";

/**
 * The fabrication check for resumes (D5, spec §6.4). Deterministic, and run on creation, edit, clone
 * and freeze. `errors` mean the resume claims something the bank cannot back: it is not saved.
 * `warnings` are terms the bank never mentions: freezing needs each one acknowledged.
 */
/** The bank's own prose, which is what may back a claim in the summary. */
function bankProse(bank: VerifyBank): string[] {
  const p = bank.profile;
  return [
    p?.headline,
    p?.summary,
    ...bank.items.flatMap((i) => [i.title, i.org, ...i.bullets.map((b) => b.text)]),
    ...bank.skills.map((s) => s.name),
  ].filter((t): t is string => Boolean(t));
}

const years = (bank: VerifyBank) =>
  bank.items.flatMap((i) => [i.startDate?.slice(0, 4), i.endDate?.slice(0, 4)]).filter(Boolean);

const HEADER_FIELDS = ["fullName", "headline", "email", "phone", "location"] as const;
const ITEM_FIELDS = ["title", "org", "location", "startDate", "endDate", "isCurrent"] as const;

/** Names, titles, employers and dates are copies of the bank: any difference is refused. */
function checkSnapshot(doc: ResumeDoc, bank: VerifyBank, errors: string[]): void {
  const p = bank.profile;
  if (
    !p ||
    HEADER_FIELDS.some((f) => doc.header[f] !== p[f]) ||
    linkList(doc.header.links) !== linkList(p.links)
  ) {
    errors.push("Your profile details changed since this was written.");
  }
  const items = new Map(bank.items.map((i) => [i.id, i]));
  for (const section of doc.sections) {
    for (const item of section.items) {
      const source = items.get(item.sourceItemId);
      if (!source) continue; // reported by the caller
      if (source.kind !== section.kind || ITEM_FIELDS.some((f) => item[f] !== source[f])) {
        errors.push(`"${item.title}" changed in your profile since this was written.`);
      }
    }
  }
}

export function verifyResume(doc: ResumeDoc, bank: VerifyBank): Verdict {
  const check = createCheck(bankVocabulary(bank));
  const errors: string[] = [];

  checkSnapshot(doc, bank, errors);
  errors.forEach(check.error);
  check.numbers(doc.summary, bankProse(bank), years(bank) as string[], "The summary");
  check.warn(doc.summary);

  const items = new Map(bank.items.map((i) => [i.id, i]));
  for (const section of doc.sections) {
    for (const item of section.items) {
      const source = items.get(item.sourceItemId);
      if (!source) {
        check.error(`"${item.title}" is no longer in your profile.`);
        continue;
      }
      const bullets = new Map(source.bullets.map((b) => [b.id, b.text]));
      item.bullets.forEach((bullet, i) => {
        const where = `Bullet ${String(i + 1)} of "${item.title}"`;
        const texts = bullet.sourceBulletIds.map((id) => bullets.get(id));
        if (texts.length === 0 || texts.includes(undefined)) {
          check.error(`${where} has no source in that entry of your profile.`);
          return;
        }
        check.numbers(bullet.text, texts as string[], [], where);
        check.warn(bullet.text);
      });
    }
  }

  const skills = new Set(bank.skills.map((s) => s.name.trim().toLowerCase()));
  for (const skill of doc.skills) {
    if (!skills.has(skill.trim().toLowerCase())) {
      check.error(`The skill "${skill}" is not in your profile.`);
    }
  }

  return check.verdict();
}
