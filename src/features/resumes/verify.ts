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
    kind: ResumeDoc["sections"][number]["kind"];
    isCurrent: boolean;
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
// A bare "one" is left out on purpose ("one of the"); "one million" is caught by its scale.
const NUMBER_WORDS = new RegExp(
  `\\b(?:(${alternation(TENS)})(?:[- ](one|${alternation(UNITS)}))?|(${alternation({ ...TEENS, ...UNITS })}))\\b`,
  "gi",
);
const ONE_OF_A_SCALE = /\b(?:one|an?)(?=\s+(?:hundred|thousand|million|billion|dozen)\b)/gi;

function wordsToDigits(text: string): string {
  return text
    .replace(ONE_OF_A_SCALE, "1")
    .replace(NUMBER_WORDS, (_, tens?: string, unit?: string, small?: string) => {
      if (small) {
        const key = small.toLowerCase();
        return String(TEENS[key] ?? UNITS[key]);
      }
      const unitKey = unit?.toLowerCase();
      const extra = unitKey === "one" ? 1 : (UNITS[unitKey ?? ""] ?? 0);
      return String((TENS[tens?.toLowerCase() ?? ""] ?? 0) + extra);
    });
}

const SCALES: Record<string, number> = {
  k: 1e3,
  m: 1e6,
  mm: 1e6,
  mn: 1e6,
  b: 1e9,
  bn: 1e9,
  dozen: 12,
  hundred: 100,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
};

const CURRENCIES: Record<string, string> = {
  $: "USD",
  usd: "USD",
  us$: "USD",
  dollars: "USD",
  rp: "IDR",
  idr: "IDR",
  rupiah: "IDR",
  "€": "EUR",
  eur: "EUR",
  euros: "EUR",
  "£": "GBP",
  gbp: "GBP",
  sgd: "SGD",
  s$: "SGD",
};

/** A figure: not part of a name such as "S3", with its currency, thousands, decimals, scale and unit. */
const NUMBER =
  /(?:(?<![\p{L}])(US\$|S\$|USD|IDR|SGD|EUR|GBP|Rp\.?|US)\s?|([$€£])\s?)?(?<![\p{L}\d]|\d[.,])(\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+(?:[.,]\d+)?)((?:\s?(?:hundred|thousand|million|billion|dozen)(?![\p{L}\d]))+|(?:k|mm|mn|m|bn|b)(?![\p{L}\d]))?(\s?%|\s?percent\b|x(?![\p{L}\d]))?(\s?(?:dollars|rupiah|euros)\b)?/giu;

const prepare = (text: string) =>
  wordsToDigits(text.normalize("NFKC"))
    // A currency code glued to its figure ("USD500") is not part of a name either.
    .replace(/(?<![\p{L}])(US\$|S\$|Rp\.?|USD|IDR|SGD|EUR|GBP|US)(?=\d)/giu, "$1 ")
    // A multiplier sign glued to a figure is not part of a name.
    .replace(/(?<![\p{L}])[x×](?=\d)/giu, " ");

/** Every number in a text, normalised so that "5M" equals "5,000,000" and "10 %" equals "10%". */
export function numbersIn(text: string): string[] {
  return [...prepare(text).matchAll(NUMBER)].map(
    ([, code, sign, digits = "", scales, unit, named]) => {
      const grouped = /^\d{1,3}([.,]\d{3})+$/.test(digits);
      const plain = grouped ? digits.replace(/[.,]/g, "") : digits.replace(",", ".");
      const scale = (scales?.toLowerCase().match(/[a-z]+/g) ?? []).reduce(
        (total, word) => total * (SCALES[word] ?? 1),
        1,
      );
      // Rounding hides float noise such as 1.1 * 1000.
      const value = Math.round(Number(plain) * scale * 1000) / 1000;
      const suffix = !unit ? "" : unit.trim().toLowerCase() === "x" ? "x" : "%";
      const money = (code ?? sign ?? named)?.trim().toLowerCase().replace(/\.$/, "");
      const currency = money ? (CURRENCIES[money] ?? "") : "";
      return `${currency}${String(value)}${suffix}`;
    },
  );
}

/** The figures that sources back. A money figure may also be written without its currency. */
function backed(texts: string[]): Set<string> {
  return new Set(texts.flatMap(numbersIn).flatMap((n) => [n, n.replace(/^[A-Z]{3}/, "")]));
}

/** "5 years", "18+ months": a claim about time, which only the same words in the bank can back. */
function durationsIn(text: string): string[] {
  return [...prepare(text).matchAll(/(\d+(?:[.,]\d+)?)\s?\+?[\s-]?(year|yr|month)s?\b/gi)].map(
    ([, n = "", unit = ""]) => `${n} ${unit.toLowerCase().replace("yr", "year")}s`,
  );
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

/** Capitalised openers of a bullet that are ordinary English but not verbs. */
const OPENERS = new Set(
  (
    "a an the i my as at in on for with and also while after before during since now currently " +
    "previously this that these those its their our we key responsible experienced skilled focused " +
    "passionate strong hands end full engineer developer designer analyst student graduate " +
    "software product data web mobile"
  ).split(" "),
);

/** Verbs a bullet commonly starts with; their -s, -ed and -ing forms are recognised too. */
const VERBS = new Set(
  (
    "achieve act adapt add administer advise analyse analyze apply architect assemble assess assist " +
    "audit author automate boost build bring buy chair champion clarify coach code collaborate " +
    "collect combine communicate compile complete compose conduct configure consolidate construct " +
    "consult contribute control convert coordinate create cut debug define deliver demonstrate " +
    "deploy design detect develop devise diagnose direct document draft drive earn edit eliminate " +
    "enable engineer enhance ensure establish evaluate execute expand expedite explore facilitate " +
    "fix formulate found gather generate give grow guide handle help hire hold identify implement " +
    "improve increase influence initiate install instrument integrate introduce investigate keep " +
    "launch lead learn lower maintain make manage map measure mentor merge migrate model modernise " +
    "modernize monitor negotiate onboard operate optimise optimize orchestrate organise organize " +
    "oversee own package pair participate perform pilot plan present prevent prioritise prioritize " +
    "produce profile program promote propose prototype provide publish raise rebuild redesign " +
    "reduce refactor release remove replace report represent research resolve respond restructure " +
    "review revamp rewrite run save scale secure sell serve set shape ship simplify solve speak " +
    "spearhead standardise standardize start streamline strengthen structure support take teach " +
    "test track train transform translate triage troubleshoot tune unify update upgrade use " +
    "validate verify win work write"
  ).split(" "),
);
const IRREGULAR = new Set(
  (
    "led built ran wrote made drove won grew oversaw spoke brought sought rebuilt rewrote taught " +
    "held kept sold took gave began found bought chose"
  ).split(" "),
);

function isVerb(word: string): boolean {
  if (IRREGULAR.has(word)) return true;
  const stems = [word, word.replace(/s$/, ""), word.replace(/es$/, "")];
  for (const ending of ["ed", "ing"]) {
    if (!word.endsWith(ending)) continue;
    const stem = word.slice(0, -ending.length);
    stems.push(stem, `${stem}e`, stem.slice(0, -1), stem.replace(/i$/, "y"));
  }
  return stems.some((stem) => VERBS.has(stem));
}

/** Words that claim a rank or role, and magnitudes without a figure: checked in any case. */
const CLAIMS = new Set(
  (
    "senior principal staff manager director head chief vp cto ceo founder cofounder president " +
    "supervisor hundreds thousands millions billions dozens doubled doubling tripled tripling " +
    "quadrupled halved halving tenfold"
  ).split(" "),
);
const LEAD_ROLE = /\blead\s+(?:engineer|developer|designer|analyst|architect)\b/i;

/** Terms in `text` that read as names, technologies or claims. */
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
      const opener = i === 0 && (OPENERS.has(lower) || isVerb(lower));
      const named = KNOWN_TECH.has(lower) || CLAIMS.has(lower) || marked;
      if (named || (capital && !opener && lower !== "i")) out.push(word);
    });
  }
  const lead = LEAD_ROLE.exec(text);
  if (lead) out.push(lead[0].replace(/\s+/g, " "));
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
  const lead = new RegExp(LEAD_ROLE, "gi");
  for (const [phrase] of texts.filter(Boolean).join("\n").matchAll(lead)) {
    vocabulary.add(phrase.toLowerCase().replace(/\s+/g, " "));
  }
  return vocabulary;
}

const known = (vocabulary: Set<string>, term: string): boolean => {
  const t = term.toLowerCase();
  // A phrase is backed only if the bank has it, word for word.
  if (t.includes(" ")) return vocabulary.has(t);
  return vocabulary.has(t) || vocabulary.has(`${t}s`) || vocabulary.has(t.replace(/s$/, ""));
};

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

const linkList = (links: { label: string; url: string }[]) =>
  JSON.stringify(links.map((l) => [l.label, l.url]));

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
  const checkNumbers = (text: string, sources: string[], extra: string[], where: string) => {
    const allowed = backed([...sources, ...extra]);
    const times = new Set(sources.flatMap(durationsIn));
    const invented = [
      ...numbersIn(text).filter((n) => !allowed.has(n)),
      ...durationsIn(text).filter((d) => !times.has(d)),
    ];
    if (invented.length > 0) {
      errors.push(
        `${where} has a number your profile does not back: ${[...new Set(invented)].join(", ")}.`,
      );
    }
  };

  checkSnapshot(doc, bank, errors);
  checkNumbers(doc.summary, bankProse(bank), years(bank) as string[], "The summary");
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
        checkNumbers(bullet.text, texts as string[], [], where);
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
