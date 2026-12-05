import { z } from "zod";
import { MAX_MAIL_BYTES, type IncomingMail } from "./ingest";
import { dmarcPassed, envelopeAddress, fromAddress } from "./sender";

/**
 * Reads one Gmail label with the REST API and `fetch` (the free transport, spec §9). Read-only: the
 * scope is checked on every token. Two fixed hosts, no redirects, a timeout and a size cap. Tokens
 * stay in memory and no error carries a response body.
 */
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  label: string;
}

export type GmailErrorCode = "auth" | "scope" | "label" | "request" | "too_large" | "bad_response";

export class GmailError extends Error {
  constructor(
    readonly code: GmailErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GmailError";
  }
}

export interface MailSource {
  /** Message ids in the label, newest first. */
  list(): Promise<string[]>;
  get(id: string): Promise<IncomingMail>;
}

const MessageId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const TokenResponse = z.object({ access_token: z.string().min(1), scope: z.string() });
const LabelsResponse = z.object({
  labels: z.array(z.object({ id: z.string().max(200), name: z.string() })).default([]),
});
const ListResponse = z.object({
  messages: z.array(z.object({ id: MessageId })).default([]),
  nextPageToken: z.string().max(500).optional(),
});

interface Part {
  mimeType?: string | undefined;
  filename?: string | undefined;
  headers?: { name: string; value: string }[] | undefined;
  body?: { size?: number | undefined; data?: string | undefined } | undefined;
  parts?: Part[] | undefined;
}
const Part: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
    body: z.object({ size: z.number().optional(), data: z.string().optional() }).optional(),
    parts: z.array(Part).optional(),
  }),
);
const MessageResponse = z.object({
  id: MessageId,
  internalDate: z.string().regex(/^\d{1,15}$/),
  payload: Part,
});

async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new GmailError("too_large", "Gmail sent more than this app reads.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function call<S extends z.ZodType>(
  url: string,
  init: RequestInit,
  schema: S,
  failure: GmailErrorCode,
): Promise<z.output<S>> {
  let body: string;
  try {
    const response = await fetch(url, {
      ...init,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new GmailError(failure, `Gmail refused the request (${String(response.status)}).`);
    }
    body = await readCapped(response);
  } catch (error) {
    if (error instanceof GmailError) throw error;
    throw new GmailError(failure, "Gmail could not be reached.");
  }
  let parsed;
  try {
    // Also catches a message nested deeply enough to overflow the recursive part schema.
    parsed = schema.safeParse(JSON.parse(body));
  } catch {
    parsed = undefined;
  }
  if (!parsed?.success) {
    throw new GmailError("bad_response", "Gmail answered in an unexpected format.");
  }
  return parsed.data;
}

function decode(part: Part): string {
  const data = part.body?.data;
  if (!data) return "";
  const type = part.headers?.find((h) => h.name.toLowerCase() === "content-type")?.value ?? "";
  const charset = /charset\s*=\s*"?([\w-]{1,40})/i.exec(type)?.[1] ?? "utf-8";
  const bytes = Buffer.from(data, "base64url");
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** The inline text and HTML parts. `oversize` also covers a body Gmail keeps as an attachment. */
function bodies(payload: Part) {
  const out = { text: "", html: "", oversize: false };
  let bytes = 0;
  const walk = (part: Part, depth: number) => {
    if (depth > 10 || out.oversize) return;
    const wanted = part.mimeType === "text/plain" || part.mimeType === "text/html";
    if (wanted && !part.filename) {
      const declared = part.body?.size ?? 0;
      bytes += declared;
      if (bytes > MAX_MAIL_BYTES || (!part.body?.data && declared > 0)) {
        out.oversize = true;
        return;
      }
      out[part.mimeType === "text/html" ? "html" : "text"] += decode(part);
    }
    for (const child of part.parts ?? []) walk(child, depth + 1);
  };
  walk(payload, 0);
  return out;
}

function toIncomingMail(message: z.output<typeof MessageResponse>): IncomingMail {
  const headers = message.payload.headers ?? [];
  const from = fromAddress(headers);
  const { text, html, oversize } = bodies(message.payload);
  return {
    messageId: message.id,
    from: from ?? "",
    envelopeFrom: envelopeAddress(headers),
    senderVerified: from !== null && dmarcPassed(headers, from),
    subject: headers.find((h) => h.name.toLowerCase() === "subject")?.value ?? "",
    receivedAt: new Date(Number(message.internalDate)),
    // An oversize mail has no body here, so it is recorded as ignored.
    text: oversize ? null : text || null,
    html: oversize ? null : html || null,
  };
}

export function createGmailSource(config: GmailConfig): MailSource {
  let token: string | null = null;

  async function authorise(): Promise<{ authorization: string }> {
    if (!token) {
      const granted = await call(
        TOKEN_URL,
        {
          method: "POST",
          body: new URLSearchParams({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            refresh_token: config.refreshToken,
            grant_type: "refresh_token",
          }),
        },
        TokenResponse,
        "auth",
      );
      // A token that can do more than read mail is refused, so a broad grant cannot go unnoticed.
      if (granted.scope.trim() !== GMAIL_SCOPE) {
        throw new GmailError(
          "scope",
          "The Gmail token must have the read-only scope and no other.",
        );
      }
      token = granted.access_token;
    }
    return { authorization: `Bearer ${token}` };
  }

  const read = async <S extends z.ZodType>(path: string, schema: S) =>
    call(`${API}${path}`, { headers: await authorise() }, schema, "request");

  return {
    async list() {
      const { labels } = await read("/labels", LabelsResponse);
      const label = labels.find((l) => l.name === config.label);
      // Never fall back to the whole mailbox.
      if (!label) throw new GmailError("label", "The Gmail label was not found.");
      const ids: string[] = [];
      let page: string | undefined;
      for (let i = 0; i < MAX_PAGES; i += 1) {
        const query = new URLSearchParams({
          labelIds: label.id,
          maxResults: String(PAGE_SIZE),
          q: "newer_than:30d",
          ...(page && { pageToken: page }),
        });
        const result = await read(`/messages?${query.toString()}`, ListResponse);
        ids.push(...result.messages.map((m) => m.id));
        page = result.nextPageToken;
        if (!page) break;
      }
      return ids;
    },

    async get(id) {
      const safe = MessageId.parse(id);
      const message = await read(`/messages/${safe}?format=full`, MessageResponse);
      if (message.id !== safe) {
        throw new GmailError("bad_response", "Gmail answered with another message.");
      }
      return toIncomingMail(message);
    },
  };
}
