/**
 * The deterministic reading behind the fabrication check (D5, spec §6.4): figures, durations and
 * the words that read as names or claims. Shared by resumes and cover letters.
 */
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
  /(?:(?<![\p{L}])(US\$|S\$|USD|IDR|SGD|EUR|GBP|Rp\.?|US)\s?|([$€£])\s?)?(?<![\p{L}\d]|\d[.,])(\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+(?:[.,]\d+)?)((?:\s?(?:hundred|thousand|million|billion|dozen)(?![\p{L}\d]))+|(?:k|mm|mn|m|bn|b)(?![\p{L}\d]))?([\s-]?(?:%|per[\s-]?cent(?:age(?:[\s-]?points?)?)?\b|pct\b)|x(?![\p{L}\d]))?(\s?(?:dollars|rupiah|euros)\b)?/giu;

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
  const counted = text
    .replace(/\b(?:over|nearly|almost|about)\s+(?:a|one)\s+(?=year\b)/gi, "1 ")
    .replace(/\bone\s+(?=(?:year|month)s?\s+(?:of|in|behind)\b)/gi, "1 ");
  return [...prepare(counted).matchAll(/(\d+(?:[.,]\d+)?)\s?\+?[\s-]?(year|yr|month)s?\b/gi)].map(
    ([, n = "", unit = ""]) => `${n} ${unit.toLowerCase().replace("yr", "year")}s`,
  );
}

/** Words, keeping what makes tech names: "C++", "C#", "Node.js", ".NET". */
export function words(text: string): string[] {
  return text
    .normalize("NFKC")
    .replace(/['’]s\b/g, "")
    .split(/[^\p{L}\p{N}+#.]+/u)
    .map((w) => w.replace(/\.+$/, "").replace(/^\.+(?![\p{L}])/u, ""))
    .filter((w) => w !== "");
}

export const KNOWN_TECH = new Set(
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
export const CLAIMS = new Set(
  (
    "senior principal staff manager director head chief vp cto ceo founder cofounder president " +
    "supervisor hundreds thousands millions billions dozens doubled doubling tripled tripling " +
    "quadrupled halved halving tenfold decade decades twofold threefold fivefold twice half"
  ).split(" "),
);
/** A length of time claimed without a figure. */
const VAGUE_YEARS = /\b(?:several|many|multiple)\s+years\b/i;
export const LEAD_ROLE = /\blead\s+(?:engineer|developer|designer|analyst|architect)\b/i;

/** Terms in `text` that read as names, technologies or claims. */
function termsIn(text: string, openers: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?;:])\s+|\n+/)) {
    words(sentence).forEach((word, i) => {
      if (!/\p{L}/u.test(word)) return;
      const lower = word.toLowerCase();
      const marked = /[\p{Lu}].*[\p{Lu}]|\p{Ll}\p{Lu}|[+#]|\p{L}\.\p{L}|^\.\p{L}|\p{L}\d/u.test(
        word,
      );
      const capital = /^\p{Lu}/u.test(word);
      const opener = i === 0 && (OPENERS.has(lower) || openers.has(lower) || isVerb(lower));
      const named = KNOWN_TECH.has(lower) || CLAIMS.has(lower) || marked;
      if (named || (capital && !opener && lower !== "i")) out.push(word);
    });
  }
  for (const phrase of [LEAD_ROLE.exec(text), VAGUE_YEARS.exec(text)]) {
    if (phrase) out.push(phrase[0].replace(/\s+/g, " "));
  }
  return out;
}

const known = (vocabulary: Set<string>, term: string): boolean => {
  const t = term.toLowerCase();
  // A phrase is backed only if the bank has it, word for word.
  if (t.includes(" ")) return vocabulary.has(t);
  return vocabulary.has(t) || vocabulary.has(`${t}s`) || vocabulary.has(t.replace(/s$/, ""));
};

/** Lower-cased words of the texts, plus the phrases that are only backed whole. */
export function vocabularyOf(texts: string[]): Set<string> {
  const all = texts.join("\n");
  const vocabulary = new Set(words(all).map((w) => w.toLowerCase()));
  for (const [phrase] of [LEAD_ROLE, VAGUE_YEARS].flatMap((p) => [
    ...all.matchAll(new RegExp(p, "gi")),
  ])) {
    vocabulary.add(phrase.toLowerCase().replace(/\s+/g, " "));
  }
  return vocabulary;
}

/**
 * One check over any number of texts. A figure or duration must be in that text's own sources; a
 * name or claim the vocabulary lacks is a warning.
 */
export function createCheck(vocabulary: Set<string>) {
  const errors: string[] = [];
  const warnings = new Map<string, string>(); // lower case → first spelling

  const flag = (term: string) => {
    const key = term.toLowerCase();
    if (!warnings.has(key)) warnings.set(key, term);
  };

  return {
    error: (message: string) => errors.push(message),
    flag,
    warn(text: string, openers: ReadonlySet<string> = new Set()) {
      for (const term of termsIn(text, openers)) {
        if (!known(vocabulary, term)) flag(term);
      }
    },
    /** `sources` back figures and durations; `extra` backs figures only. */
    numbers(text: string, sources: string[], extra: string[], where: string) {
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
    },
    verdict: (): Verdict => ({ errors, warnings: [...warnings.values()] }),
  };
}
