import { bankVocabulary, linkList, type VerifyBank } from "./bank";
import { createCheck, type Verdict } from "./text";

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
export const OPENERS = set(
  "your thank thanks having when with over most both here there to please if it one in dear " +
    "moreover additionally furthermore throughout today beyond finally alongside because overall " +
    "outside would look also however indeed therefore then so since given lastly first second " +
    "recently together",
);
/** Words any letter may use: dates and the local time zone. */
export const CALENDAR = set(
  "january february march april may june july august september october november december " +
    "monday tuesday wednesday thursday friday saturday sunday wib",
);
/** Parts of a company's legal name that people leave out. */
const LEGAL = set(
  "the pt cv tbk inc ltd llc pte gmbh corp co company group holdings limited indonesia",
);

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const START = "(?<![\\p{L}\\d])";
const END = "(?![\\p{L}\\d])";

/** The company as it is written in full and as people shorten it. */
export function companyName(company: string): string | null {
  if (!company) return null;
  const short = company
    .split(/\s+/)
    .filter((w) => !LEGAL.has(w.toLowerCase().replace(/[.,]/g, "")))
    .join(" ")
    .replace(/[.,]+$/, "");
  const forms = [...new Set([company, short].filter(Boolean))];
  return `(?:${forms.map(escape).join("|")})${END}`;
}

/** The job title, and its endings ("Web Engineer" for "Senior Web Engineer"), longest first. */
function titleForms(title: string): string | null {
  const parts = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const forms = parts.map((_, i) => parts.slice(i).join("[^\\p{L}\\p{N}]+"));
  return forms.length > 0 ? `(?:${forms.join("|")})${END}\\)?` : null;
}

/**
 * The ways of naming the job and company that say nothing about the writer's past. They are taken
 * out before the checks; any other mention is read as a claim.
 */
export function applicationPhrases(title: string, company: string): RegExp[] {
  const t = titleForms(title);
  const n = companyName(company);
  const job = "(?:role|position|opening|job|vacancy|internship|opportunity)";
  const role = t ? `(?:\\s+${t})?` : "";
  const atCompany = n ? `(?:\\s+(?:at|with)\\s+${n})?` : "";
  const ask =
    "(?:appl(?:y|ying|ication|ied)\\s+(?:for|to)|interest(?:ed)?\\s+in|writing\\s+about|excited\\s+about|drawn\\s+to)";
  const target = `(?:\\s+(?:the|a|an|your|this))?${n ? `(?:\\s+${n})?` : ""}${role}(?:\\s+${job})?${atCompany}`;
  const phrases = [
    `${ask}${target}`,
    `(?:this|your)${role}\\s+${job}${atCompany}`,
    ...(t ? [`the\\s+${t}\\s+${job}`] : []),
  ];
  if (n) {
    const wish =
      "(?:would(?:\\s+(?:like|love)\\s+to)?|will|hope\\s+to|want\\s+to|keen\\s+to|excited\\s+to|eager\\s+to|looking\\s+forward\\s+to|(?<!had the )(?:chance|opportunity)\\s+to)";
    const act =
      "(?:join(?:ing)?|work(?:ing)?\\s+(?:at|for|with)|contribut(?:e|ing)\\s+(?:to|at)|help(?:ing)?|support(?:ing)?)";
    phrases.push(
      `${wish}\\s+${act}\\s+${n}`,
      `at\\s+${n},?\\s+I\\s+(?:would|will|could|can|hope|want|look)`,
      `(?:admire|follow)\\s+${n}`,
      `${n}['’]s\\s+(?:mission|values|goals)`,
    );
  }
  return phrases.map((p) => new RegExp(`${START}${p}${END}`, "giu"));
}

/** A greeting's opening words and a closing's sign-off. Nothing else in them is excused. */
const salutation = (company: string | null) =>
  new RegExp(
    `^\\s*(?:(?:dear|hello|hi|greetings|good\\s+(?:morning|afternoon|day)|to)${END}[\\s,]*)?` +
      `(?:(?:the\\s+)?${company ? `(?:${company}\\s+)?` : ""}` +
      "(?:(?:hiring|recruiting|recruitment|talent(?:\\s+acquisition)?|engineering|selection)\\s+)?" +
      `(?:team|managers?|committee|recruiters?)${END}|sir(?:\\s*(?:or|/)\\s*madam)?${END}|madam${END})?\\s*[,:.!]?`,
    "iu",
  );
const SIGN_OFF =
  /(?:(?:^|(?<=[.!?,]))\s*(?:yours\s+(?:sincerely|faithfully)|(?:best|kind|warm)\s+(?:regards|wishes)|many\s+thanks|thank\s+you|sincerely|regards|respectfully|thanks|cheers|best)\s*[,.!]?\s*)+$/iu;

/**
 * The fabrication check for cover letters: the resume rules (D5) applied to free paragraphs. A figure
 * must be in the paragraph's own sources or the profile's headline and summary.
 */
export function verifyLetter(doc: VerifyLetter, bank: VerifyBank, job: LetterJob): Verdict {
  const company = job.company?.trim() ?? "";
  const name = companyName(company);
  const mention = name ? new RegExp(`${START}${name}`, "giu") : null;
  const worked = mention !== null && bank.items.some((i) => (i.org ?? "").match(mention) !== null);
  const phrases = applicationPhrases(job.title, company);
  const check = createCheck(new Set([...bankVocabulary(bank), ...CALENDAR]));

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

  /** Figures and names are read from the text without its application phrases. */
  const read = (text: string, sources: string[], years: string[], where: string) => {
    const claims = phrases.reduce((rest, phrase) => rest.replace(phrase, " "), text);
    check.numbers(claims, sources, years, where);
    if (!mention) {
      check.warn(claims, OPENERS);
      return;
    }
    // A company the profile does not list as an employer is only named in an application phrase.
    if (!worked && claims.match(mention)) check.flag(`how ${company} is mentioned`);
    check.warn(claims.replace(mention, " "), OPENERS);
  };

  read(doc.greeting.replace(salutation(name), " "), [], [], "The greeting");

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
    read(paragraph.text, sources, years, where);
  });

  read(doc.closing.replace(SIGN_OFF, " "), [], [], "The closing");
  return check.verdict();
}
