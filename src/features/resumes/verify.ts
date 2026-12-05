import type { ResumeDoc } from "./schema";

/**
 * The fabrication check (D5, spec §6.4). Deterministic, and run on creation, edit, clone and freeze.
 * `errors` mean the resume claims something the bank cannot back: it is not saved. `warnings` are
 * terms the bank never mentions: freezing needs each one acknowledged.
 */
export interface VerifyBank {
  profile: {
    fullName: string;
    headline: string | null;
    summary: string | null;
    location: string | null;
    email: string | null;
    phone: string | null;
    links: { label: string; url: string }[];
  } | null;
  items: {
    id: string;
    title: string;
    org: string | null;
    location: string | null;
    startDate: string | null;
    endDate: string | null;
    tags: string[];
    bullets: { id: string; text: string }[];
  }[];
  skills: { name: string }[];
}

export interface Verdict {
  errors: string[];
  warnings: string[];
}

const UNITS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};
const TEENS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const alternation = (words: Record<string, number>) => Object.keys(words).join("|");
// "one" is left out on purpose: "one of the" is prose, not a figure.
const NUMBER_WORDS = new RegExp(
  `\\b(?:(${alternation(TENS)})(?:[- ](one|${alternation(UNITS)}))?|(${alternation({ ...TEENS, ...UNITS })}))\\b`,
  "gi",
);

function wordsToDigits(text: string): string {
  return text.replace(NUMBER_WORDS, (_, tens?: string, unit?: string, small?: string) => {
    if (small) {
      const key = small.toLowerCase();
      return String(TEENS[key] ?? UNITS[key]);
    }
    const unitKey = unit?.toLowerCase();
    const extra = unitKey === "one" ? 1 : (UNITS[unitKey ?? ""] ?? 0);
    return String((TENS[tens?.toLowerCase() ?? ""] ?? 0) + extra);
  });
}

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  K: 1e3,
  M: 1e6,
  mn: 1e6,
  B: 1e9,
  bn: 1e9,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
};

/** A figure: not part of a name such as "S3", with its thousands, decimals, scale and unit. */
const NUMBER =
  /(?<![\p{L}\d]|\d[.,])(\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+(?:[.,]\d+)?)(?:\s?(thousand|million|billion)\b|(k|K|M|B|mn|bn)(?![\p{L}\d]))?(\s?%|\s?percent\b|x(?![\p{L}\d]))?/gu;

/** Every number in a text, normalised so that "5M" equals "5,000,000" and "10 %" equals "10%". */
export function numbersIn(text: string): string[] {
  const prepared = wordsToDigits(text.normalize("NFKC"))
    // A currency or multiplier sign glued to a figure is not part of a name.
    .replace(/(?<![\p{L}])(Rp|USD|IDR|SGD|EUR|US|[x×])(?=\d)/gu, "$1 ");
  return [...prepared.matchAll(NUMBER)].map(([, digits = "", word, letter, unit]) => {
    const grouped = /^\d{1,3}([.,]\d{3})+$/.test(digits);
    const plain = grouped ? digits.replace(/[.,]/g, "") : digits.replace(",", ".");
    const scale = MULTIPLIERS[(word ?? letter ?? "").trim()] ?? 1;
    // Rounding hides float noise such as 1.1 * 1000.
    const value = Math.round(Number(plain) * scale * 1000) / 1000;
    const suffix = !unit ? "" : unit.trim() === "x" ? "x" : "%";
    return `${String(value)}${suffix}`;
  });
}

/** Words, keeping what makes tech names: "C++", "C#", "Node.js", ".NET". */
function words(text: string): string[] {
  return text
    .normalize("NFKC")
    .replace(/['’]s\b/g, "")
    .split(/[^\p{L}\p{N}+#.]+/u)
    .map((w) => w.replace(/\.+$/, "").replace(/^\.+(?![\p{L}])/u, ""))
    .filter((w) => w !== "");
}

const KNOWN_TECH = new Set(
  (
    "kubernetes docker aws azure gcp terraform ansible jenkins graphql grpc kafka rabbitmq redis " +
    "postgres postgresql mysql mongodb elasticsearch snowflake spark hadoop airflow python java " +
    "kotlin golang rust ruby rails php laravel django flask spring typescript javascript angular " +
    "vue svelte next.js nuxt node.js nestjs flutter swift android ios linux nginx figma " +
    "webpack vite jest cypress playwright selenium tensorflow pytorch openai llm microservices " +
    "serverless devops ci/cd oauth webassembly tailwind sass firebase supabase vercel"
  ).split(" "),
);

/** Capitalised openers of a bullet that are ordinary English, besides words ending in -ed or -ing. */
const OPENERS = new Set(
  (
    "a an the i my led built ran run cut wrote made drove won grew set own owns also as at in on for " +
    "with led lead leads build builds design designs ship ships work works worked responsible key " +
    "senior junior experienced skilled focused passionate strong hands-on end-to-end full-stack " +
    "engineer developer designer manager analyst student graduate software product data web mobile " +
    "now currently previously since while after before during taught held kept sold took gave began " +
    "oversaw spoke brought sought rebuilt rewrote this that these those its their our we"
  ).split(" "),
);

/** Terms in `text` that read as names or technologies. */
function termsIn(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?;:])\s+|\n+/)) {
    words(sentence).forEach((word, i) => {
      if (!/\p{L}/u.test(word)) return;
      const lower = word.toLowerCase();
      const marked = /[\p{Lu}].*[\p{Lu}]|\p{Ll}\p{Lu}|[+#]|\p{L}\.\p{L}|^\.\p{L}|\p{L}\d/u.test(
        word,
      );
      const capital = /^\p{Lu}/u.test(word);
      const opener = i === 0 && (OPENERS.has(lower) || /(ed|ing)$/.test(lower));
      if (KNOWN_TECH.has(lower) || marked || (capital && !opener && lower !== "i")) out.push(word);
    });
  }
  return out;
}

function bankVocabulary(bank: VerifyBank): Set<string> {
  const p = bank.profile;
  const texts = [
    p?.fullName,
    p?.headline,
    p?.summary,
    p?.location,
    ...(p?.links ?? []).flatMap((l) => [l.label, l.url]),
    ...bank.items.flatMap((i) => [
      i.title,
      i.org,
      i.location,
      ...i.tags,
      ...i.bullets.map((b) => b.text),
    ]),
    ...bank.skills.map((s) => s.name),
  ];
  const vocabulary = new Set<string>();
  for (const word of words(texts.filter(Boolean).join("\n"))) {
    vocabulary.add(word.toLowerCase());
  }
  return vocabulary;
}

const known = (vocabulary: Set<string>, term: string) => {
  const t = term.toLowerCase();
  return vocabulary.has(t) || vocabulary.has(`${t}s`) || vocabulary.has(t.replace(/s$/, ""));
};

/** What may back a number in the summary: the bank's own prose, and the years of its entries. */
function summaryNumbers(bank: VerifyBank): Set<string> {
  const p = bank.profile;
  const texts = [
    p?.headline,
    p?.summary,
    ...bank.items.flatMap((i) => [
      i.title,
      i.org,
      ...i.bullets.map((b) => b.text),
      i.startDate?.slice(0, 4),
      i.endDate?.slice(0, 4),
    ]),
    ...bank.skills.map((s) => s.name),
  ];
  return new Set(texts.flatMap((t) => (t ? numbersIn(t) : [])));
}

export function verifyResume(doc: ResumeDoc, bank: VerifyBank): Verdict {
  const errors: string[] = [];
  const vocabulary = bankVocabulary(bank);
  const warnings = new Map<string, string>(); // lower case → first spelling

  const warn = (text: string) => {
    for (const term of termsIn(text)) {
      if (!known(vocabulary, term)) {
        const key = term.toLowerCase();
        if (!warnings.has(key)) warnings.set(key, term);
      }
    }
  };
  const checkNumbers = (text: string, allowed: Set<string>, where: string) => {
    const invented = numbersIn(text).filter((n) => !allowed.has(n));
    if (invented.length > 0) {
      errors.push(`${where} has a number your profile does not back: ${invented.join(", ")}.`);
    }
  };

  checkNumbers(doc.summary, summaryNumbers(bank), "The summary");
  warn(doc.summary);

  const items = new Map(bank.items.map((i) => [i.id, i]));
  for (const section of doc.sections) {
    for (const item of section.items) {
      const source = items.get(item.sourceItemId);
      if (!source) {
        errors.push(`"${item.title}" is no longer in your profile.`);
        continue;
      }
      const bullets = new Map(source.bullets.map((b) => [b.id, b.text]));
      item.bullets.forEach((bullet, i) => {
        const where = `Bullet ${String(i + 1)} of "${item.title}"`;
        const texts = bullet.sourceBulletIds.map((id) => bullets.get(id));
        if (texts.length === 0 || texts.includes(undefined)) {
          errors.push(`${where} has no source in that entry of your profile.`);
          return;
        }
        checkNumbers(bullet.text, new Set(texts.flatMap((t) => numbersIn(t ?? ""))), where);
        warn(bullet.text);
      });
    }
  }

  const skills = new Set(bank.skills.map((s) => s.name.trim().toLowerCase()));
  for (const skill of doc.skills) {
    if (!skills.has(skill.trim().toLowerCase())) {
      errors.push(`The skill "${skill}" is not in your profile.`);
    }
  }

  return { errors, warnings: [...warnings.values()] };
}
