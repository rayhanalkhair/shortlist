import { bankVocabulary, linkList, type VerifyBank } from "./bank";
import { CLAIMS, createCheck, KNOWN_TECH, words, type Verdict } from "./text";

/** What the check reads of a cover letter. */
export interface VerifyLetter {
  header: {
    fullName: string;
    email: string | null;
    phone: string | null;
    location: string | null;
    links: { label: string; url: string }[];
  };
  greeting: string;
  /** `sourceIds` are bank entry or bullet ids; a paragraph that claims nothing has none. */
  paragraphs: { text: string; sourceIds: string[] }[];
  closing: string;
}

/** The job the letter is addressed to: naming it is not a claim about the writer. */
export interface LetterJob {
  title: string;
  company: string | null;
}

const set = (list: string) => new Set(list.split(" "));
const OPENERS = set(
  "your thank thanks having when with over most both here there to please if it one in dear",
);
/** Words of a salutation or sign-off, allowed only there. */
const SALUTATION = set(
  "dear hiring team manager sir madam recruiter recruitment talent acquisition committee hello " +
    "sincerely regards best kind warm thank thanks you yours faithfully",
);

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PAST =
  "built|led|ran|shipped|designed|developed|managed|created|wrote|delivered|maintained|launched|" +
  "improved|worked|interned|served|was";

/** Ways of saying "I have worked there" about a company. */
function pastEmployer(company: string): RegExp {
  const name = `${escape(company)}(?![\\p{L}\\d])`;
  return new RegExp(
    [
      `\\b(?:worked|interned|served|employed|spent[^.!?]*)\\s+(?:at|for|with)\\s+${name}`,
      `\\bmy\\s+(?:time|work|role|years?|internship|experience)\\s+(?:at|with)\\s+${name}`,
      `\\bat\\s+${name},?\\s+I\\s+(?:${PAST})\\b`,
      `\\bI\\s+(?:have\\s+)?(?:${PAST.replace("|was", "")})\\b[^.!?]*\\bat\\s+${name}`,
    ].join("|"),
    "iu",
  );
}

/**
 * The fabrication check for cover letters: the resume rules (D5) applied to free paragraphs. A figure
 * must be in the paragraph's own sources or the profile's headline and summary.
 */
export function verifyLetter(doc: VerifyLetter, bank: VerifyBank, job: LetterJob): Verdict {
  const vocabulary = bankVocabulary(bank);
  const company = job.company?.trim() ?? "";
  const companyInBank = words(company).every((w) => vocabulary.has(w.toLowerCase()));
  // The job's own title and company are not claims; a rank or a technology in them still is.
  const allowed = new Set(vocabulary);
  for (const word of words(`${job.title}\n${company}`)) {
    const lower = word.toLowerCase();
    if (!CLAIMS.has(lower) && !KNOWN_TECH.has(lower)) allowed.add(lower);
  }
  const check = createCheck(allowed);

  const p = bank.profile;
  const header = ["fullName", "email", "phone", "location"] as const;
  if (
    !p ||
    header.some((f) => doc.header[f] !== p[f]) ||
    linkList(doc.header.links) !== linkList(p.links)
  ) {
    check.error("Your profile details changed since this was written.");
  }

  const about = [p?.headline, p?.summary].filter((v): v is string => Boolean(v));
  const withoutName = (text: string) =>
    company ? text.replace(new RegExp(escape(company), "giu"), " ") : text;
  const claimsPast = company && !companyInBank ? pastEmployer(company) : null;
  const names = (text: string) => {
    check.warn(text, OPENERS);
    if (claimsPast?.test(text)) check.flag(`${company} as a past employer`);
  };

  const salutation = (text: string, where: string) => {
    check.numbers(withoutName(text), [], [], where);
    names(text.replace(/\p{L}+/gu, (word) => (SALUTATION.has(word.toLowerCase()) ? "" : word)));
  };

  salutation(doc.greeting, "The greeting");

  const entries = new Map(bank.items.map((i) => [i.id, i]));
  const bullets = new Map(
    bank.items.flatMap((i) => i.bullets.map((b) => [b.id, { item: i, text: b.text }] as const)),
  );
  doc.paragraphs.forEach((paragraph, i) => {
    const where = `Paragraph ${String(i + 1)}`;
    const sources: string[] = [...about];
    const years: string[] = [];
    for (const id of paragraph.sourceIds) {
      const entry = entries.get(id);
      const bullet = bullets.get(id);
      const item = entry ?? bullet?.item;
      if (!item) {
        check.error(`${where} points at something no longer in your profile.`);
        return;
      }
      sources.push(item.title, item.org ?? "");
      if (bullet) sources.push(bullet.text);
      else sources.push(item.location ?? "", ...item.bullets.map((b) => b.text));
      years.push(...[item.startDate, item.endDate].flatMap((d) => (d ? [d.slice(0, 4)] : [])));
    }
    check.numbers(withoutName(paragraph.text), sources, years, where);
    names(paragraph.text);
  });

  salutation(doc.closing, "The closing");
  return check.verdict();
}
