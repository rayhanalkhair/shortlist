/**
 * What the capture page accepts (spec §12). Everything here comes from a stranger's page: the
 * browser and the server both check the shape, and nothing is saved without a click.
 * Shared with the client: no server imports.
 */
import { JOB_MAX_CHARS } from "@/features/jobs/prompt";

export const CAPTURE_MAX_CHARS = 60_000;
export const CAPTURE_TITLE_MAX = 500;
export const CAPTURE_URL_MAX = 2048;
/** What the bookmarklet puts in the address when it cannot post a message. */
export const FRAGMENT_TEXT_MAX = 6000;
/** An encoded fragment of that size stays far under this. */
const FRAGMENT_MAX = 600_000;
export const READY_MESSAGE = "capture:ready";
export const PAGE_MESSAGE = "capture:page";
const FRAGMENT_PREFIX = "#c=";
const STORE_KEY = "capture";
const KEEP_MS = 30 * 60_000;

export interface CapturedPage {
  url: string;
  title: string;
  text: string;
}

export interface Capture {
  page: CapturedPage;
  /** True when the browser confirmed the page that sent it is on the address it gave. */
  checked: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export function parsePayload(value: unknown): CapturedPage | null {
  if (!isObject(value)) return null;
  const { url, title, text } = value;
  if (typeof url !== "string" || typeof title !== "string" || typeof text !== "string") return null;
  if (url.length > CAPTURE_URL_MAX || title.length > CAPTURE_TITLE_MAX) return null;
  if (text.length > CAPTURE_MAX_CHARS || text.trim() === "") return null;
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;
  return { url, title, text };
}

/**
 * A `message` event. Null: not ours, ignore it. Only the window that opened this one may send, and
 * the address it gives must be on the origin the browser says it sent from.
 */
export function readMessage(
  event: { source: unknown; origin: string; data: unknown },
  opener: unknown,
): { page: CapturedPage } | "malformed" | null {
  if (!opener || event.source !== opener) return null;
  if (!isObject(event.data) || event.data.type !== PAGE_MESSAGE) return null;
  const page = parsePayload(event.data.payload);
  if (!page || new URL(page.url).origin !== event.origin) return "malformed";
  return { page };
}

/** The fallback in the address after `#`, which browsers never send to the server. */
export function parseFragment(hash: string): { page: CapturedPage } | "malformed" | null {
  if (!hash.startsWith(FRAGMENT_PREFIX)) return null;
  if (hash.length > FRAGMENT_MAX) return "malformed";
  try {
    const page = parsePayload(JSON.parse(decodeURIComponent(hash.slice(FRAGMENT_PREFIX.length))));
    return page ? { page } : "malformed";
  } catch {
    return "malformed";
  }
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Kept in this tab only, so it survives signing in. A browser may refuse storage. */
export function keepCapture(store: Store, capture: Capture, now: number): void {
  try {
    store.setItem(STORE_KEY, JSON.stringify({ ...capture, at: now }));
  } catch {
    // The page still shows it; only the trip through sign-in would lose it.
  }
}

export function dropCapture(store: Store): void {
  try {
    store.removeItem(STORE_KEY);
  } catch {
    // Nothing was kept.
  }
}

export function restoreCapture(store: Store, now: number): Capture | null {
  try {
    const kept: unknown = JSON.parse(store.getItem(STORE_KEY) ?? "null");
    if (isObject(kept) && typeof kept.at === "number" && now - kept.at <= KEEP_MS) {
      const page = parsePayload(kept.page);
      if (page) return { page, checked: kept.checked === true };
    }
  } catch {
    // Unreadable or refused: treat it as nothing kept.
  }
  dropCapture(store);
  return null;
}

/** What is saved: the title, then as much of the page as one job may hold. */
export const jobTextOf = (page: CapturedPage) =>
  `${page.title}\n\n${page.text}`.trim().slice(0, JOB_MAX_CHARS);
