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

  const fresh = await db
    .select()
    .from(jobLeads)
    .where(
      and(
        eq(jobLeads.ownerId, ownerId),
        eq(jobLeads.status, "new"),
        sql`${jobLeads.triageScore} is null`,
      ),
    );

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

/** The one way a job with an address is saved: the usual parse, then the matching lead is linked. */
export async function saveJobAndLink(
  db: Db,
  ai: AiClient,
  ownerId: string,
  input: { text: string; sourceUrl: string | null },
): Promise<Result<SavedJob>> {
  const saved = await parseJob(db, ai, ownerId, input);
  if (saved.ok && input.sourceUrl) {
    await linkLeads(db, ownerId, saved.data.jobId, input.sourceUrl);
  }
  return saved;
}

/**
 * Save a lead as a job from text the person pasted. The lead's address is kept as the job's source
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
  const saved = await saveJobAndLink(db, ai, ownerId, { text, sourceUrl: lead.url });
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
}

const MAIL_SHOWN = 10;

/** Mail still waiting to be read, and the latest mail that was set aside. */
export async function listMail(
  db: Db,
  ownerId: string,
): Promise<{ waiting: MailItem[]; ignored: MailItem[] }> {
  const pick = {
    id: inboundEmails.id,
    subject: inboundEmails.subject,
    from: inboundEmails.fromAddress,
    status: sql<MailItem["status"]>`${inboundEmails.status}`,
    receivedAt: inboundEmails.receivedAt,
  };
  const waiting = await db
    .select(pick)
    .from(inboundEmails)
    .where(
      and(
        eq(inboundEmails.ownerId, ownerId),
        inArray(inboundEmails.status, ["received", "failed"]),
        isNotNull(inboundEmails.text),
      ),
    )
    .orderBy(desc(inboundEmails.receivedAt), desc(inboundEmails.id))
    .limit(MAIL_SHOWN);
  const ignored = await db
    .select(pick)
    .from(inboundEmails)
    .where(and(eq(inboundEmails.ownerId, ownerId), eq(inboundEmails.status, "ignored")))
    .orderBy(desc(inboundEmails.receivedAt), desc(inboundEmails.id))
    .limit(MAIL_SHOWN);
  return { waiting, ignored };
}

/** The person asked: the three tries start again, and the mail is read now. */
export async function retryMail(
  db: Db,
  ai: AiClient,
  ownerId: string,
  emailId: string,
): Promise<Result<{ read: true }>> {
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
  const outcome = await extractEmail(db, ai, ownerId, emailId);
  if (outcome.status === "extracted") return ok({ read: true });
  if (outcome.status === "deferred") {
    return outcome.limit
      ? fail(
          "limit",
          "The AI limit for background work is reached. Try again later; nothing is lost.",
        )
      : fail("conflict", "This mail is already being read.");
  }
  if (outcome.status === "skipped") return fail("not_found", "That mail has already been read.");
  return fail("upstream", "The mail could not be read this time. Try again.");
}
