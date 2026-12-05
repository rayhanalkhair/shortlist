import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { parseJob, type SavedJob } from "@/features/jobs/service";
import type { AiClient } from "@/lib/ai/types";
import { inboundEmails, jobLeads } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { extractEmail } from "../email/extract";
import { getPrefs } from "../prefs/service";
import { excludedBy, type Exclusion } from "../triage/prefilter";
import { matchKey } from "./match";
import { jobTextFromLead } from "./text";
import { LEAD_PAGE_SIZE, type LeadStatus } from "./status";

export interface LeadItem {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
  /** The real host of the link, shown beside it. */
  host: string;
  source: (typeof jobLeads.$inferSelect)["source"];
  score: number | null;
  reason: string | null;
  status: LeadStatus;
  jobId: string | null;
  createdAt: Date;
  /** Why the preferences keep this lead out of ranking, or null. */
  excluded: Exclusion | null;
  /** The source gave the posting itself, so saving needs no pasting. */
  hasText: boolean;
}

export interface LeadPage {
  rows: LeadItem[];
  page: number;
  pageCount: number;
  counts: Record<LeadStatus, number>;
  /** New leads that a ranking run would still pick up. */
  unranked: number;
}

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : url);

/** The most the count of unranked leads reaches; triage looks at as many. */
const UNRANKED_COUNTED = 500;

/** The inbox: best score first, unranked after them, newest first within a score. */
export async function listLeads(
  db: Db,
  ownerId: string,
  options: { status?: LeadStatus; page?: number } = {},
): Promise<LeadPage> {
  const status = options.status ?? "new";
  const grouped = await db
    .select({ status: jobLeads.status, count: sql<number>`count(*)::int` })
    .from(jobLeads)
    .where(eq(jobLeads.ownerId, ownerId))
    .groupBy(jobLeads.status);
  const counts: LeadPage["counts"] = { new: 0, dismissed: 0, promoted: 0 };
  for (const g of grouped) counts[g.status] = g.count;

  const pageCount = Math.max(1, Math.ceil(counts[status] / LEAD_PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Math.trunc(options.page ?? 1) || 1));
  const prefs = await getPrefs(db, ownerId);
  const rows = await db
    .select()
    .from(jobLeads)
    .where(and(eq(jobLeads.ownerId, ownerId), eq(jobLeads.status, status)))
    .orderBy(
      sql`${jobLeads.triageScore} desc nulls last`,
      desc(jobLeads.createdAt),
      desc(jobLeads.id),
    )
    .limit(LEAD_PAGE_SIZE)
    .offset((page - 1) * LEAD_PAGE_SIZE);

  // What the next ranking runs can reach, no more. The posting text is loaded only when a keyword
  // could be in it: feeds fill this table.
  const fresh = await db
    .select({
      title: jobLeads.title,
      company: jobLeads.company,
      location: jobLeads.location,
      snippet: jobLeads.snippet,
      description: prefs.excludeKeywords.length > 0 ? jobLeads.description : sql<null>`null`,
    })
    .from(jobLeads)
    .where(
      and(
        eq(jobLeads.ownerId, ownerId),
        eq(jobLeads.status, "new"),
        sql`${jobLeads.triageScore} is null`,
      ),
    )
    .orderBy(desc(jobLeads.createdAt), desc(jobLeads.id))
    .limit(UNRANKED_COUNTED);

  return {
    rows: rows.map((r) => ({
      id: r.id,
      title: r.title,
      company: r.company,
      location: r.location,
      url: r.url,
      host: hostOf(r.url),
      source: r.source,
      score: r.triageScore,
      reason: r.triageReason,
      status: r.status,
      jobId: r.jobId,
      createdAt: r.createdAt,
      excluded: r.triageScore === null ? excludedBy(r, prefs) : null,
      hasText: jobTextFromLead(r) !== null,
    })),
    page,
    pageCount,
    counts,
    unranked: fresh.filter((r) => !excludedBy(r, prefs)).length,
  };
}

const GONE = "That lead is no longer in the inbox.";

const unsaved = (ownerId: string, id: string) =>
  and(eq(jobLeads.id, id), eq(jobLeads.ownerId, ownerId), ne(jobLeads.status, "promoted"));

/** Dismiss a lead, or put a dismissed one back. A saved lead keeps its job. */
export async function setLeadStatus(
  db: Db,
  ownerId: string,
  leadId: string,
  status: "new" | "dismissed",
): Promise<Result<{ status: LeadStatus }>> {
  const rows = await db
    .update(jobLeads)
    .set({ status })
    .where(unsaved(ownerId, leadId))
    .returning({ status: jobLeads.status });
  return rows[0] ? ok(rows[0]) : fail("not_found", GONE);
}

/** A lead that can still become a job. */
export async function getOpenLead(db: Db, ownerId: string, leadId: string) {
  const [row] = await db.select().from(jobLeads).where(unsaved(ownerId, leadId));
  return row ?? null;
}

/** Marks every unsaved lead for the same posting as saved as this job. */
async function linkLeads(db: Db, ownerId: string, jobId: string, sourceUrl: string) {
  const key = matchKey(sourceUrl);
  if (key === null) return;
  const open = await db
    .select({ id: jobLeads.id, url: jobLeads.url })
    .from(jobLeads)
    .where(and(eq(jobLeads.ownerId, ownerId), ne(jobLeads.status, "promoted")));
  const ids = open.filter((lead) => matchKey(lead.url) === key).map((lead) => lead.id);
  if (ids.length === 0) return;
  await db
    .update(jobLeads)
    .set({ status: "promoted", jobId })
    .where(and(eq(jobLeads.ownerId, ownerId), inArray(jobLeads.id, ids)));
}

/**
 * The one way a job with an address is saved: the usual parse, then the matching lead is linked.
 * `link: false` is for an address nobody confirmed, which must not take over a lead.
 */
export async function saveJobAndLink(
  db: Db,
  ai: AiClient,
  ownerId: string,
  input: { text: string; sourceUrl: string | null },
  { link = true }: { link?: boolean } = {},
): Promise<Result<SavedJob>> {
  const saved = await parseJob(db, ai, ownerId, input);
  if (saved.ok && link && input.sourceUrl) {
    await linkLeads(db, ownerId, saved.data.jobId, input.sourceUrl);
  }
  return saved;
}

/**
 * Save a lead as a job, from text the person pasted or, when they pasted none, from the text its
 * feed gave. The lead's address is kept as the job's source
 * and is never requested: job sites are not scraped (D9).
 */
export async function promoteLead(
  db: Db,
  ai: AiClient,
  ownerId: string,
  leadId: string,
  text: string,
): Promise<Result<SavedJob>> {
  const lead = await getOpenLead(db, ownerId, leadId);
  if (!lead) return fail("not_found", GONE);
  const saved = await saveJobAndLink(db, ai, ownerId, {
    text: text.trim() ? text : (jobTextFromLead(lead) ?? text),
    sourceUrl: lead.url,
  });
  if (saved.ok) {
    await db
      .update(jobLeads)
      .set({ status: "promoted", jobId: saved.data.jobId })
      .where(unsaved(ownerId, leadId));
  }
  return saved;
}

export interface MailItem {
  id: string;
  subject: string;
  from: string;
  status: "received" | "failed" | "ignored";
  receivedAt: Date;
  /** Some of it has been read into leads already. */
  partly: boolean;
}

export interface MailLists {
  waiting: MailItem[];
  ignored: MailItem[];
  waitingTotal: number;
  ignoredTotal: number;
}

const MAIL_SHOWN = 10;

/** Mail still waiting to be read, and the latest mail that was set aside. */
export async function listMail(db: Db, ownerId: string): Promise<MailLists> {
  const pick = {
    id: inboundEmails.id,
    subject: inboundEmails.subject,
    from: inboundEmails.fromAddress,
    status: sql<MailItem["status"]>`${inboundEmails.status}`,
    receivedAt: inboundEmails.receivedAt,
    partly: sql<boolean>`${inboundEmails.nextChunk} > 0`,
  };
  const isWaiting = and(
    eq(inboundEmails.ownerId, ownerId),
    inArray(inboundEmails.status, ["received", "failed"]),
    isNotNull(inboundEmails.text),
  );
  const isIgnored = and(eq(inboundEmails.ownerId, ownerId), eq(inboundEmails.status, "ignored"));
  const count = async (where: typeof isWaiting) => {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(inboundEmails)
      .where(where);
    return row?.n ?? 0;
  };
  const waiting = await db
    .select(pick)
    .from(inboundEmails)
    .where(isWaiting)
    .orderBy(desc(inboundEmails.receivedAt), desc(inboundEmails.id))
    .limit(MAIL_SHOWN);
  const ignored = await db
    .select(pick)
    .from(inboundEmails)
    .where(isIgnored)
    .orderBy(desc(inboundEmails.receivedAt), desc(inboundEmails.id))
    .limit(MAIL_SHOWN);
  return {
    waiting,
    ignored,
    waitingTotal: await count(isWaiting),
    ignoredTotal: await count(isIgnored),
  };
}

/** The person asked: the three tries start again, and the mail is read now. */
export async function retryMail(
  db: Db,
  ai: AiClient,
  ownerId: string,
  emailId: string,
): Promise<Result<{ added: number }>> {
  const reset = await db
    .update(inboundEmails)
    .set({ attempts: 0 })
    .where(
      and(
        eq(inboundEmails.id, emailId),
        eq(inboundEmails.ownerId, ownerId),
        inArray(inboundEmails.status, ["received", "failed"]),
      ),
    )
    .returning({ id: inboundEmails.id });
  if (reset.length === 0) return fail("not_found", "That mail has already been read.");
  const progress = async () => {
    const [row] = await db
      .select({ leads: inboundEmails.leadCount, chunk: inboundEmails.nextChunk })
      .from(inboundEmails)
      .where(and(eq(inboundEmails.id, emailId), eq(inboundEmails.ownerId, ownerId)));
    return row ?? { leads: 0, chunk: 0 };
  };
  const before = await progress();
  const outcome = await extractEmail(db, ai, ownerId, emailId);
  const after = await progress();
  if (outcome.status === "extracted") return ok({ added: after.leads - before.leads });
  if (outcome.status === "deferred") {
    if (!outcome.limit) return fail("conflict", "This mail is already being read.");
    // A long mail takes more than one background minute: say what happened and what to do.
    const part =
      after.chunk > before.chunk
        ? `Part of this mail was read (leads added: ${String(after.leads - before.leads)}). `
        : "";
    return fail(
      "limit",
      `${part}The AI limit for background work is reached. Wait a minute and choose Read now again. If it still stops, the daily limit is used up until 07:00 WIB. Nothing is lost.`,
    );
  }
  if (outcome.status === "skipped") return fail("not_found", "That mail has already been read.");
  return fail("upstream", "The mail could not be read this time. Try again.");
}
