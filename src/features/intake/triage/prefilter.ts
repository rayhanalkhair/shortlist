import type { PrefsValues } from "../prefs/schema";

/**
 * The code filter that runs before any AI (spec §12). It is computed when needed and never stored,
 * so changing the preferences changes the answer for leads already in the inbox.
 */
export interface LeadText {
  title: string;
  company: string | null;
  location: string | null;
  snippet: string | null;
  description?: string | null;
}

export type Exclusion = { keyword: string } | { location: string };

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole words: "intern" does not exclude "Internal". */
const hasWord = (text: string, word: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, "iu").test(text);

/**
 * A lead with no stated location is kept: unknown is not a mismatch. With locations set, a lead
 * passes when it names one of them, or says remote and remote is fine.
 */
export function excludedBy(lead: LeadText, prefs: PrefsValues): Exclusion | null {
  const text = [lead.title, lead.company, lead.location, lead.snippet, lead.description]
    .filter(Boolean)
    .join("\n");
  const keyword = prefs.excludeKeywords.find((word) => hasWord(text, word));
  if (keyword !== undefined) return { keyword };

  const location = lead.location?.trim();
  if (!location || prefs.locations.length === 0) return null;
  const lower = location.toLowerCase();
  if (prefs.locations.some((wanted) => lower.includes(wanted.toLowerCase()))) return null;
  if (prefs.remoteOk && /remote/i.test(location)) return null;
  return { location };
}
