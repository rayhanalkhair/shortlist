import { lookup } from "node:dns/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { fail, ok, type Result } from "@/lib/result";
import { isPublicAddress } from "./address";
import { htmlToText } from "./html-text";

/**
 * Fetch a web page named by the user, without letting that name reach anything private (spec §6.2):
 * https on 443 only, every resolved address public, the connection pinned to the checked address
 * (no second DNS answer), each redirect checked the same way, one deadline for everything, and a
 * byte cap on both the wire and the decompressed body.
 */
export const FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
const MAX_URL_CHARS = 2000;

const TEXT_TYPES = new Set(["text/html", "text/plain", "application/xhtml+xml"]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export interface Address {
  address: string;
  family: number;
}

export interface FetchDeps {
  resolve: (hostname: string) => Promise<Address[]>;
  request: (options: RequestOptions, onResponse: (res: IncomingMessage) => void) => ClientRequest;
  timeoutMs: number;
}

const defaults: FetchDeps = {
  resolve: (hostname) => lookup(hostname, { all: true, order: "verbatim" }),
  request: httpsRequest,
  timeoutMs: FETCH_TIMEOUT_MS,
};

class Refused extends Error {}

/** Job sites the app never requests, however it was asked or redirected (D9). */
const NEVER_FETCHED = ["linkedin.com", "lnkd.in", "glints.com", "jobstreet.com", "jobstreet.co.id"];

const neverFetched = (hostname: string) => {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  return NEVER_FETCHED.some((d) => host === d || host.endsWith(`.${d}`));
};

const refuse = (message: string): never => {
  throw new Refused(message);
};

/** Parse and check everything about an address that does not need DNS. */
function checkUrl(value: string, base?: URL): URL {
  if (value.length > MAX_URL_CHARS) refuse("That link is too long.");
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return refuse("That is not a valid link.");
  }
  if (url.protocol !== "https:") refuse("Only https links can be opened.");
  // The URL parser drops the default port, so anything left is not 443.
  if (url.port !== "") refuse("Only the standard https port can be used.");
  if (url.username !== "" || url.password !== "") refuse("Links with a user name are not opened.");
  if (neverFetched(url.hostname)) refuse("The app does not read pages from this job site.");
  return url;
}

/** Resolve a host and insist that every answer is public; return the one to connect to. */
async function publicAddress(url: URL, deps: FetchDeps, signal: AbortSignal): Promise<Address> {
  // WHATWG parsing has already turned decimal, hex and octal IPv4 forms into dotted quads.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  const answers = family
    ? [{ address: host, family }]
    : await abortable(deps.resolve(host), signal);
  const first = answers[0];
  if (!first) return refuse("That site could not be found.");
  if (!answers.every((a) => isPublicAddress(a.address))) {
    refuse("That link points to a private address.");
  }
  // The socket is pinned to one address, so there is no fallback: take IPv4 when there is one,
  // since many networks (serverless ones too) have no IPv6 route.
  return answers.find((a) => a.family === 4) ?? first;
}

/** A DNS lookup cannot be cancelled, so stop waiting for it instead. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      reject(new Error("aborted"));
    };
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", stop);
    });
  });
}

/** Answers every lookup with the checked address, so the socket cannot go anywhere else. */
const pinned =
  ({ address, family }: Address): LookupFunction =>
  (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };

function open(
  url: URL,
  target: Address,
  deps: FetchDeps,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const req = deps.request(
      {
        protocol: "https:",
        host,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        // No shared pool: a pooled socket would skip the pinned lookup.
        agent: false,
        lookup: pinned(target),
        signal,
        headers: {
          host: url.host,
          accept: "text/html,application/xhtml+xml,text/plain;q=0.8",
          "accept-encoding": "gzip, br",
          "user-agent": "Mozilla/5.0 (compatible; JobPageReader/1.0)",
        },
      },
      resolve,
    );
    req.on("error", reject);
    req.end();
  });
}

function decoded(res: IncomingMessage): Readable {
  const encoding = (res.headers["content-encoding"] ?? "identity").trim().toLowerCase();
  if (encoding === "identity" || encoding === "") return res;
  const inflate =
    encoding === "gzip" || encoding === "x-gzip"
      ? createGunzip()
      : encoding === "br"
        ? createBrotliDecompress()
        : encoding === "deflate"
          ? createInflate()
          : refuse("That page is sent in a format that cannot be read.");
  res.on("error", (error) => inflate.destroy(error));
  return res.pipe(inflate);
}

/** Read at most the cap, counting both what arrives and what it expands to. */
async function readBody(res: IncomingMessage, signal: AbortSignal): Promise<Buffer> {
  const tooBig = "That page is too large to read.";
  let wire = 0;
  res.on("data", (chunk: Buffer) => {
    wire += chunk.length;
    if (wire > FETCH_MAX_BYTES) res.destroy(new Refused(tooBig));
  });
  const stream = decoded(res);
  const stop = () => stream.destroy(new Error("aborted"));
  signal.addEventListener("abort", stop, { once: true });
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > FETCH_MAX_BYTES) refuse(tooBig);
      chunks.push(chunk);
    }
    // A cut connection must not pass off half a page as the whole one.
    if (signal.aborted || !res.complete) throw new Error("incomplete");
    return Buffer.concat(chunks);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

function toText(body: Buffer, contentType: string): string {
  const [type = "", ...params] = contentType.split(";").map((p) => p.trim().toLowerCase());
  const charset = params
    .find((p) => p.startsWith("charset="))
    ?.slice(8)
    .replace(/"/g, "");
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset || "utf-8");
  } catch {
    decoder = new TextDecoder();
  }
  const text = decoder.decode(body);
  return type === "text/plain" ? text.trim() : htmlToText(text);
}

export async function safeFetchText(
  link: string,
  overrides: Partial<FetchDeps> = {},
): Promise<Result<{ url: string; text: string }>> {
  const deps = { ...defaults, ...overrides };
  const signal = AbortSignal.timeout(deps.timeoutMs);
  let response: IncomingMessage | undefined;
  try {
    let url = checkUrl(link.trim());
    for (let hop = 0; ; hop += 1) {
      const target = await publicAddress(url, deps, signal);
      response = await open(url, target, deps, signal);
      const status = response.statusCode ?? 0;

      if (REDIRECTS.has(status)) {
        const next = response.headers.location;
        response.destroy();
        if (!next) refuse("That link did not return a page.");
        if (hop >= MAX_REDIRECTS) refuse("That link redirects too many times.");
        url = checkUrl(next ?? "", url);
        continue;
      }
      if (status < 200 || status >= 300) refuse("The site did not return the page.");

      const contentType = response.headers["content-type"] ?? "";
      const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
      if (!TEXT_TYPES.has(type)) refuse("That link is not a text page.");

      const text = toText(await readBody(response, signal), contentType);
      if (text === "") refuse("No text could be read from that page.");
      return ok({ url: url.toString(), text });
    }
  } catch (error) {
    if (error instanceof Refused) return fail("validation", error.message);
    if (signal.aborted) return fail("upstream", "The site took too long to answer.");
    return fail("upstream", "The link could not be opened.");
  } finally {
    response?.destroy();
  }
}
