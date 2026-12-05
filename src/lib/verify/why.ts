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
const APPLICANT = /(?<![\p{L}])(?:applicant|candidate)s?(?![\p{L}])/iu;
/** A length of experience: the kind of figure a post asks for and a person might claim. */
const EXPERIENCE =
  /(?:years?|yrs?|months?)(?:['’]|\s+(?:of|in|with)(?![\p{L}]))|experience|decade/iu;
const ASKS =
  "(?:asks?\\s+for|requires?|needs?|wants?|expects?|seeks?|lists?|looks?\\s+for|is\\s+looking\\s+for)";
/** A second clause could turn a requirement into a claim ("..., which Ana has"). */
const SECOND_CLAUSE = /[,;:()—–]|\s-\s|(?<![\p{L}])(?:which|who|that|so|because|but)(?![\p{L}])/iu;
/** A full stop after these does not end a sentence. */
const SENTENCES = /(?<=[.!?])(?<!(?:e\.g|i\.e|inc|ltd|corp|co|vs)\.)\s+|\n+/iu;

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LEGAL_FRONT = /^(?:the|pt|cv)\.?\s+/i;
const LEGAL_END = /[\s,]+(?:tbk|inc|ltd|llc|pte|gmbh|corp|co|company|group|holdings|limited)\.?$/i;

/** The company in full and with its legal words dropped from either end. */
function companyForms(company: string): string[] {
  const forms = new Set<string>();
  const walk = (name: string) => {
    if (!name || forms.has(name)) return;
    forms.add(name);
    walk(name.replace(LEGAL_FRONT, ""));
    walk(name.replace(LEGAL_END, ""));
  };
  walk(company);
  return [...forms];
}

/**
 * How a sentence about the company opens: the company, the post or "the <job title> role" as its
 * subject.
 */
function companySubject(job: WhyJob): RegExp {
  const words = job.title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const titles = words.map((_, i) => words.slice(i).join("[^\\p{L}\\p{N}]+"));
  const title = titles.length > 0 ? `(?:(?:${titles.join("|")})\\s+)?` : "";
  const names = companyForms(job.company?.trim() ?? "").map(escape);
  const subjects = [
    "you",
    "your",
    "they",
    "their",
    `(?:the|this)\\s+${title}(?:company|team|role|post|job|position|product)`,
    ...names,
  ];
  return new RegExp(`^\\W*(?:${subjects.join("|")})(?![\\p{L}\\d])`, "iu");
}

/**
 * A sentence that states something about the company. It opens with the company or the post, never
 * speaks of the writer, and when it names a length of experience it only says that this is asked
 * for. Everything else is read as a claim about the writer, which the post cannot back.
 */
function aboutCompany(sentence: string, subject: RegExp, writer: RegExp | null): boolean {
  const opening = subject.exec(sentence);
  if (!opening || FIRST_PERSON.test(sentence) || APPLICANT.test(sentence)) return false;
  if (writer?.test(sentence)) return false;
  if (!EXPERIENCE.test(sentence)) return true;
  const rest = sentence.slice(opening[0].length);
  const asks = new RegExp(`^(?:\\s+[\\p{L}]+){0,2}?\\s+${ASKS}(?![\\p{L}])`, "iu");
  return asks.test(rest) && !SECOND_CLAUSE.test(rest);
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
  const writerName = bank.profile?.fullName ?? "";
  const company = job.company?.trim() ?? "";
  const name = companyName(company);
  const mine = createCheck(new Set([...bankVocabulary(bank), ...CALENDAR]));
  // What the profile says is no evidence about the company.
  const theirs = createCheck(
    new Set([...CALENDAR, ...vocabularyOf([job.rawText, job.title, company])]),
  );
  const subject = companySubject(job);
  const parts = (writerName.match(/[\p{L}]{3,}/gu) ?? []).map(escape);
  const writer =
    parts.length > 0 ? new RegExp(`(?<![\\p{L}])(?:${parts.join("|")})(?![\\p{L}])`, "iu") : null;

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

  const companyOpeners = new Set([...OPENERS, "they", "their", "you"]);
  const plain = text.split(SENTENCES).map((s) => s.replace(/(?<![\p{L}])(?:e\.g|i\.e)\./giu, " "));
  for (const sentence of plain.filter((s) => s.trim() !== "")) {
    if (aboutCompany(sentence, subject, writer)) {
      theirs.numbers(sentence, [job.rawText, job.title], [], "The answer");
      theirs.warn(sentence, companyOpeners);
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
  const fromPost = b.errors.map((e) =>
    e.replace("your profile does not back", "the job post does not have"),
  );
  return {
    errors: [...new Set([...a.errors, ...fromPost])],
    warnings: [...new Set([...a.warnings, ...b.warnings])],
  };
}
