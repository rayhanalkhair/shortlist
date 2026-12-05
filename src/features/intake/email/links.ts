import { createHash } from "node:crypto";
import { htmlToText } from "@/lib/fetch/html-text";

/**
 * Links are taken out of a mail in code. The text the AI reads carries aliases ([l1], [l2]) in their
 * place, so no address ever reaches the model and the model cannot introduce one.
 */
export const MAX_LINKS = 500;
const MAX_URL = 2048;
const MAX_TAG = 8192;

const TRACKING =
  /^(utm_.*|trk|trkemail|refid|trackingid|midtoken|midsig|lipi|eid|otptoken|fbclid|gclid|mc_cid|mc_eid)$/i;

/** An https address with no credentials in it, or null. */
export function safeHttpsUrl(raw: string): URL | null {
  if (raw.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname) return null;
  return url;
}

/**
 * Known click-tracker redirects and the parameter that holds their target. Any other address keeps
 * its parameters: a job page may carry a `redirect=` of its own. Unverified against real alerts.
 */
const TRACKERS: { host: string; path: string; params: string[] }[] = [
  { host: "www.google.com", path: "/url", params: ["q", "url"] },
  { host: "www.linkedin.com", path: "/redir/redirect", params: ["url"] },
];

/**
 * A known tracker is unwrapped only when the target is written in the address itself. Nothing is
 * ever requested to find out where a link goes (spec §12).
 */
export function unwrap(url: URL): URL {
  const tracker = TRACKERS.find((t) => t.host === url.hostname && t.path === url.pathname);
  for (const name of tracker?.params ?? []) {
    const value = url.searchParams.get(name);
    const inner = value ? safeHttpsUrl(value) : null;
    if (inner) return inner;
  }
  return url;
}

/** The same posting in two alerts must give the same id: tracking parameters and order go. */
export function normaliseUrl(url: URL): string {
  const out = new URL(url.href);
  out.hash = "";
  for (const name of [...out.searchParams.keys()]) {
    if (TRACKING.test(name)) out.searchParams.delete(name);
  }
  out.searchParams.sort();
  return out.href;
}

export const externalId = (url: string) => createHash("sha256").update(url).digest("hex");

export interface PreparedMail {
  text: string;
  /** `links[0]` is `l1`. */
  links: string[];
}

function collector() {
  const links: string[] = [];
  const seen = new Map<string, number>();
  const alias = (raw: string): string => {
    const parsed = safeHttpsUrl(raw.trim());
    if (!parsed) return "";
    const href = unwrap(parsed).href;
    let at = seen.get(href);
    if (at === undefined) {
      if (links.length >= MAX_LINKS) return "";
      at = links.push(href);
      seen.set(href, at);
    }
    return ` [l${String(at)}] `;
  };
  return { links, alias };
}

/** `[l3]` written by the sender would pass for one of ours. */
const defuse = (text: string) => text.replace(/\[(?=l\d)/gi, "(");

const URL_IN_TEXT = /https?:\/\/[^\s<>"'()[\]]+/gi;
const HREF = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

const tidy = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .trim();

/** One forward scan, like `htmlToText`: this is a stranger's input. */
function aliasAnchors(html: string, alias: (raw: string) => string): string {
  const lower = html.replace(/[A-Z]+/g, (s) => s.toLowerCase());
  const out: string[] = [];
  let copied = 0;
  let at = 0;
  while (at < html.length) {
    const open = lower.indexOf("<a", at);
    if (open === -1) break;
    const close = html.indexOf(">", open + 2);
    if (close === -1) break;
    at = close + 1;
    if (!/\s/.test(html[open + 2] ?? "") || close - open > MAX_TAG) continue;
    const match = HREF.exec(html.slice(open, close));
    const href = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").replace(/&amp;/gi, "&");
    out.push(html.slice(copied, close + 1), alias(href));
    copied = close + 1;
  }
  out.push(html.slice(copied));
  return out.join("");
}

/** HTML when there is any (alerts put their links there), otherwise the plain text part. */
export function prepareMail(mail: { text: string | null; html: string | null }): PreparedMail {
  const { links, alias } = collector();
  if (mail.html) {
    // Defused before our own aliases go in. A bracket written as an HTML entity survives this; the
    // worst it can do is point at another link of the same mail.
    const text = htmlToText(aliasAnchors(defuse(mail.html), alias));
    // Addresses written out in the visible text are dropped: only anchors count here.
    return { text: tidy(text.replace(URL_IN_TEXT, " ")), links };
  }
  const text = defuse(mail.text ?? "").replace(URL_IN_TEXT, (raw) => {
    // A full stop or comma after an address belongs to the sentence.
    let end = raw.length;
    while (end > 0 && ".,;:!?".includes(raw.charAt(end - 1))) end -= 1;
    return (alias(raw.slice(0, end)) || " ") + raw.slice(end);
  });
  return { text: tidy(text), links };
}
