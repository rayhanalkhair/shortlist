import { bankVocabulary, type VerifyBank } from "./bank";
import { applicationPhrases, CALENDAR, companyName, OPENERS } from "./letter";
import { createCheck, vocabularyOf, type Verdict } from "./text";

/** The post a "why this company" or "why this role" answer is about. */
export interface WhyJob {
  title: string;
  company: string | null;
  rawText: string;
}

const FIRST_PERSON = /(?<![\p{L}])(?:I|me|my|mine|myself|we|us|our)(?![\p{L}])/iu;
const SUBJECTS =
  "you|your|they|their|(?:the|this)\\s+(?:company|team|role|post|job|position|product)";

/**
 * A sentence that states something about the company: it opens with the company or the post as its
 * subject and never speaks of the writer. Everything else is read as a claim about the writer, so
 * "With 5 years of React, your team..." cannot borrow its figure from the post.
 */
function aboutCompany(sentence: string, name: string | null): boolean {
  const subjects = name ? `${SUBJECTS}|${name}` : SUBJECTS;
  return (
    new RegExp(`^\\W*(?:${subjects})(?![\\p{L}\\d])`, "iu").test(sentence) &&
    !FIRST_PERSON.test(sentence)
  );
}

/**
 * The fabrication check for why-answers (spec §10.3, §12). Claims about the writer come from the
 * bank only; the post backs facts about the company only. `sourceIds` are the entry or bullet ids
 * the AI cited; null (the person's own edit) lets the whole bank back a figure.
 */
export function verifyWhy(
  text: string,
  bank: VerifyBank,
  job: WhyJob,
  sourceIds: string[] | null,
): Verdict {
  const company = job.company?.trim() ?? "";
  const name = companyName(company);
  const mine = createCheck(new Set([...bankVocabulary(bank), ...CALENDAR]));
  const theirs = createCheck(
    new Set([
      ...bankVocabulary(bank),
      ...CALENDAR,
      ...vocabularyOf([job.rawText, job.title, company]),
    ]),
  );

  const entries = new Map(bank.items.map((i) => [i.id, i]));
  const bullets = new Map(
    bank.items.flatMap((i) => i.bullets.map((b) => [b.id, { item: i, text: b.text }] as const)),
  );
  const p = bank.profile;
  const sources = [p?.headline, p?.summary].filter((v): v is string => Boolean(v));
  const years: string[] = [];
  for (const id of sourceIds ?? bank.items.map((i) => i.id)) {
    const bullet = bullets.get(id);
    const item = entries.get(id) ?? bullet?.item;
    if (!item) {
      mine.error("The answer points at something no longer in your profile.");
      continue;
    }
    sources.push(item.title, item.org ?? "");
    if (bullet) sources.push(bullet.text);
    else sources.push(item.location ?? "", ...item.bullets.map((b) => b.text));
    years.push(...[item.startDate, item.endDate].flatMap((d) => (d ? [d.slice(0, 4)] : [])));
  }

  const phrases = applicationPhrases(job.title, company);
  const mention = name ? new RegExp(`(?<![\\p{L}\\d])${name}`, "giu") : null;
  const placed = name ? new RegExp(`(?<![\\p{L}\\d])(?:at|for|with)\\s+${name}`, "iu") : null;
  const worked = mention !== null && bank.items.some((i) => (i.org ?? "").match(mention) !== null);

  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim() !== "")) {
    if (aboutCompany(sentence, name)) {
      theirs.numbers(sentence, [...sources, job.rawText], years, "The answer");
      theirs.warn(sentence, OPENERS);
      continue;
    }
    // Naming the job one is applying for claims nothing about the writer's past.
    const claims = phrases.reduce((rest, phrase) => rest.replace(phrase, " "), sentence);
    mine.numbers(claims, sources, years, "The answer");
    if (placed && !worked && placed.test(claims)) mine.flag(`how ${company} is mentioned`);
    mine.warn(mention ? claims.replace(mention, " ") : claims, OPENERS);
  }

  const a = mine.verdict();
  const b = theirs.verdict();
  return {
    errors: [...new Set([...a.errors, ...b.errors])],
    warnings: [...new Set([...a.warnings, ...b.warnings])],
  };
}
