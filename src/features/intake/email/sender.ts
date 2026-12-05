/**
 * Is the From address real? Anyone can put any From on a mail and a Gmail filter will still label
 * it. Gmail records its own check in `Authentication-Results`; only the FIRST such header counts
 * (Gmail adds it above whatever the sender wrote), and it must say DMARC passed for the From domain.
 */
export interface Header {
  name: string;
  value: string;
}

const values = (headers: Header[], name: string) =>
  headers.filter((h) => h.name.toLowerCase() === name).map((h) => h.value);

const ADDRESS = /^[^\s<>@",;:()[\]\\]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

/** The one address in a From or Return-Path header, or null when it is unclear. */
export function addressOf(value: string | undefined): string | null {
  if (!value || value.length > 1000) return null;
  // A display name may contain anything, including another address in quotes.
  const bare = value.replace(/"(?:\\.|[^"\\])*"/g, " ").trim();
  const angled = [...bare.matchAll(/<([^<>]*)>/g)];
  if (angled.length > 1) return null;
  const candidate = (angled[0]?.[1] ?? bare).trim();
  return ADDRESS.test(candidate) ? candidate.toLowerCase() : null;
}

export const fromAddress = (headers: Header[]): string | null => {
  const all = values(headers, "from");
  return all.length === 1 ? addressOf(all[0]) : null;
};

export const envelopeAddress = (headers: Header[]): string | null =>
  addressOf(values(headers, "return-path")[0]);

export function dmarcPassed(headers: Header[], from: string): boolean {
  const first = values(headers, "authentication-results")[0];
  if (!first || first.length > 8000) return false;
  // Quoted strings and comments hold sender-chosen text; neither may carry a result.
  let bare = first.replace(/"(?:\\.|[^"\\])*"/g, " ");
  for (let i = 0; i < 4; i += 1) bare = bare.replace(/\([^()]*\)/g, " ");
  if (/["()\\]/.test(bare)) return false;
  const [server, ...results] = bare.split(";").map((s) => s.trim());
  if (server?.toLowerCase() !== "mx.google.com") return false;
  const dmarc = results.filter((r) => /^dmarc\s*=/i.test(r));
  const [only] = dmarc;
  if (dmarc.length !== 1 || !only || !/^dmarc\s*=\s*pass(\s|$)/i.test(only)) return false;
  const aligned = /\sheader\.from\s*=\s*([a-z0-9.-]+)(?:\s|$)/i.exec(only)?.[1]?.toLowerCase();
  if (!aligned || !aligned.includes(".")) return false;
  const domain = from.slice(from.lastIndexOf("@") + 1);
  return domain === aligned || domain.endsWith(`.${aligned}`);
}
