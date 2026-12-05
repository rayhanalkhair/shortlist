import { z } from "zod";
import { htmlToText } from "@/lib/fetch/html-text";
import { safeHttpsUrl } from "../email/links";

/**
 * What every feed and company board shares. Each adapter has a fixed host, so none of them goes
 * through `safeFetchText`: https only, no redirects, a timeout, a size cap and a shape check. A
 * `User-Agent` names the client generically.
 */
export interface LeadInput {
  externalId: string;
  url: string;
  title: string;
  company: string | null;
  location: string | null;
  snippet: string | null;
  description: string | null;
  postedAt: Date | null;
  expiresAt: Date | null;
}

export type FetchLike = typeof fetch;

export const FEED_TIMEOUT_MS = 10_000;
/** A large company board with full descriptions runs to a few megabytes. */
export const MAX_FEED_BYTES = 8 * 1024 * 1024;
const USER_AGENT = "job-search-client/1.0";

export type FeedErrorCode = "network" | "status" | "too_large" | "format" | "token";

export class FeedError extends Error {
  constructor(
    readonly code: FeedErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FeedError";
  }
}

async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_FEED_BYTES) {
      await reader.cancel();
      throw new FeedError("too_large", "The source sent more than this app reads.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function fetchJson(
  url: string,
  fetcher: FetchLike = fetch,
  timeoutMs = FEED_TIMEOUT_MS,
): Promise<unknown> {
  if (!url.startsWith("https://")) throw new FeedError("network", "Only https sources are read.");
  let body: string;
  try {
    const response = await fetcher(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new FeedError("status", `The source answered ${String(response.status)}.`);
    }
    body = await readCapped(response);
  } catch (error) {
    if (error instanceof FeedError) throw error;
    throw new FeedError("network", "The source could not be reached.");
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new FeedError("format", "The source answered in an unexpected format.");
  }
}

export function parseFeed<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data);
  if (!parsed.success)
    throw new FeedError("format", "The source answered in an unexpected format.");
  return parsed.data;
}

/** Plain text on its way through `toLeadInput`, which reads markup. */
export const asText = (plain: string | null | undefined) =>
  (plain ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/**
 * One bad item is skipped; it never costs the rest of the feed. When not one item has the expected
 * shape the source has changed, and saying so beats reporting nothing new.
 */
export function mapItems<S extends z.ZodType>(
  items: unknown[],
  schema: S,
  toLead: (item: z.output<S>) => LeadInput | null,
): LeadInput[] {
  const leads: LeadInput[] = [];
  let shaped = 0;
  for (const raw of items) {
    const parsed = schema.safeParse(raw);
    if (parsed.success) shaped += 1;
    const lead = parsed.success ? toLead(parsed.data) : null;
    if (lead) leads.push(lead);
  }
  if (items.length > 0 && shaped === 0) {
    throw new FeedError("format", "The source answered in an unexpected format.");
  }
  return leads;
}

const FIELD_CHARS = 200;
const SNIPPET_CHARS = 200;
/** Some feeds list every country a job is open to, and the location filter must see them all. */
const LOCATION_CHARS = 3000;
/** More than the job parser reads, and enough to bound what a lead costs to store. */
export const DESCRIPTION_CHARS = 12_000;
const ID_CHARS = 300;

/** Postgres text cannot hold NUL. */
const clean = (value: string) => value.replaceAll("\u0000", "");

export const field = (value: string | null | undefined, max = FIELD_CHARS): string | null =>
  clean(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max) || null;

interface Raw {
  externalId: string | number;
  url: string;
  title: string;
  company?: string | null | undefined;
  location?: string | null | undefined;
  /** Markup or plain text; both come out as plain text. */
  description?: string | null | undefined;
  postedAt?: Date | null;
  expiresAt?: Date | null;
}

const validDate = (date: Date | null | undefined) =>
  date && !Number.isNaN(date.getTime()) && date.getUTCFullYear() < 3000 ? date : null;

/**
 * The one way a lead is built from a source. The address must be https and, where the source has
 * hosts of its own, on one of them. It is stored and shown as a link, never requested.
 */
export function toLeadInput(raw: Raw, hosts: readonly string[] | null): LeadInput | null {
  const url = safeHttpsUrl(raw.url);
  const title = field(raw.title);
  const externalId = clean(String(raw.externalId)).trim();
  if (!url || !title || !externalId || externalId.length > ID_CHARS) return null;
  if (hosts && !hosts.includes(url.hostname)) return null;
  const description =
    clean(htmlToText(raw.description ?? ""))
      .trim()
      .slice(0, DESCRIPTION_CHARS) || null;
  return {
    externalId,
    url: url.href,
    title,
    company: field(raw.company),
    location: field(raw.location, LOCATION_CHARS),
    snippet: description ? description.replace(/\s+/g, " ").slice(0, SNIPPET_CHARS) : null,
    description,
    postedAt: validDate(raw.postedAt),
    expiresAt: validDate(raw.expiresAt),
  };
}
