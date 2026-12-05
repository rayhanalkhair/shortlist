import { and, eq, inArray } from "drizzle-orm";
import { inboundEmails } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { prepareMail } from "./links";

/**
 * The seam between a mail transport and the rest of intake. Today the transport is the Gmail label
 * reader (gmail.ts); a signed webhook could call `ingestEmail` the same way. A transport must set
 * `senderVerified` only on proof it checked itself, never on what the mail says about itself.
 */
export interface IncomingMail {
  /** The transport's id for this message. Stable, and not chosen by the sender. */
  messageId: string;
  from: string;
  envelopeFrom: string | null;
  senderVerified: boolean;
  subject: string;
  receivedAt: Date;
  text: string | null;
  html: string | null;
}

/** Spec §10.2: a mail body over 512 KB is not read. */
export const MAX_MAIL_BYTES = 512 * 1024;
export const MAX_TEXT_CHARS = 100_000;

type Source = (typeof inboundEmails.$inferSelect)["source"];

/** Unverified against real alerts: no samples were available when this was written. */
const SOURCE_DOMAINS: [Source, string[]][] = [
  ["email_glints", ["glints.com"]],
  ["email_jobstreet", ["jobstreet.com", "jobstreet.co.id"]],
  ["email_linkedin", ["linkedin.com"]],
];

export const domainOf = (address: string) =>
  address.slice(address.lastIndexOf("@") + 1).toLowerCase();

export function sourceOf(from: string): Source {
  const domain = domainOf(from);
  for (const [source, domains] of SOURCE_DOMAINS) {
    if (domains.some((d) => domain === d || domain.endsWith(`.${d}`))) return source;
  }
  return "email_other";
}

/** Postgres text cannot hold NUL. */
const clip = (value: string, max: number) => value.replaceAll("\u0000", "").slice(0, max);

const size = (value: string | null) => (value ? Buffer.byteLength(value, "utf8") : 0);

/** Which of these message ids are already stored, so a transport need not fetch them again. */
export async function knownMessageIds(
  db: Db,
  ownerId: string,
  ids: string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ messageId: inboundEmails.messageId })
    .from(inboundEmails)
    .where(and(eq(inboundEmails.ownerId, ownerId), inArray(inboundEmails.messageId, ids)));
  return new Set(rows.map((r) => r.messageId));
}

/**
 * Stores one message once. Only a verified sender on a known job site is read: anyone can mail the
 * owner, and a passing DMARC check says who sent it, not that they may add leads. Everything else,
 * and a body that is empty or too big, is recorded as `ignored` with no text and never reaches the AI.
 */
export async function ingestEmail(
  db: Db,
  ownerId: string,
  mail: IncomingMail,
): Promise<"received" | "ignored" | "duplicate"> {
  const source = sourceOf(mail.from);
  const readable =
    mail.senderVerified &&
    source !== "email_other" &&
    size(mail.html) + size(mail.text) <= MAX_MAIL_BYTES;
  const prepared = readable ? prepareMail(mail) : null;
  const text = prepared ? clip(prepared.text, MAX_TEXT_CHARS).trim() : "";
  // No links, no leads: a lead is a link.
  const kept = prepared && text !== "" && prepared.links.length > 0 ? prepared : null;
  const status = kept ? "received" : "ignored";
  const rows = await db
    .insert(inboundEmails)
    .values({
      ownerId,
      messageId: clip(mail.messageId, 200),
      fromAddress: clip(mail.from, 320),
      envelopeFrom: mail.envelopeFrom ? clip(mail.envelopeFrom, 320) : null,
      senderVerified: mail.senderVerified,
      source,
      subject: clip(mail.subject, 300),
      receivedAt: mail.receivedAt,
      text: kept ? text : null,
      links: kept ? kept.links : null,
      status,
    })
    .onConflictDoNothing()
    .returning({ id: inboundEmails.id });
  return rows.length === 0 ? "duplicate" : status;
}
