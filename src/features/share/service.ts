import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { ResumeDoc, SECTION_KINDS } from "@/features/resumes/schema";
import { comments, jobs, resumeVersions, reviews, shareLinks } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import {
  COMMENTS_PER_LINK,
  LINK_DAYS,
  REVIEWS_PER_LINK,
  SHARE_SECTIONS,
  type GuestReview,
  type ShareLinkInput,
  type ShareSection,
} from "./schema";

const DAY_MS = 86_400_000;

/** Submit attempts a link takes in one window, successful or not. */
const SUBMITS_PER_WINDOW = 5;
const SUBMIT_WINDOW_MS = 10 * 60_000;

/** 32 random bytes in base64url. Anything else is not a token and never reaches the database. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/**
 * Make a link to a frozen version. The token is returned once and only its hash is stored, so a link
 * cannot be read back later.
 */
export async function createShareLink(
  db: Db,
  ownerId: string,
  { versionId, label, showContact }: ShareLinkInput,
  now = new Date(),
): Promise<Result<{ id: string; token: string }>> {
  const [version] = await db
    .select({ status: resumeVersions.status })
    .from(resumeVersions)
    .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.ownerId, ownerId)));
  if (!version) return fail("not_found", "That resume no longer exists.");
  if (version.status !== "frozen") {
    return fail("conflict", "Freeze this version before sharing it.");
  }
  const token = randomBytes(32).toString("base64url");
  const [row] = await db
    .insert(shareLinks)
    .values({
      ownerId,
      resumeVersionId: versionId,
      tokenHash: hashToken(token),
      label,
      showContact,
      createdAt: now,
      expiresAt: new Date(now.getTime() + LINK_DAYS * DAY_MS),
    })
    .returning({ id: shareLinks.id });
  if (!row) throw new Error("share link insert returned no row");
  return ok({ id: row.id, token });
}

/** The one rule for a usable link, used by reading and by submitting. */
const live = (token: string, now: Date) =>
  and(
    eq(shareLinks.tokenHash, hashToken(token)),
    isNull(shareLinks.revokedAt),
    gt(shareLinks.expiresAt, now),
  );

async function usage(db: Db, linkId: string) {
  const [row] = await db
    .select({
      reviews: sql<number>`count(distinct ${reviews.id})::int`,
      comments: sql<number>`count(${comments.id})::int`,
    })
    .from(reviews)
    .leftJoin(comments, eq(comments.reviewId, reviews.id))
    .where(and(eq(reviews.shareLinkId, linkId), eq(reviews.type, "human")));
  return { reviews: row?.reviews ?? 0, comments: row?.comments ?? 0 };
}

/**
 * Everything a reviewer may see, built field by field so that nothing new in a stored resume shows
 * up here by itself: no ids, no source ids, no job, no salary, no other version, no label.
 */
export interface SharedResume {
  header: {
    fullName: string;
    headline: string | null;
    contact: {
      email: string | null;
      phone: string | null;
      location: string | null;
      links: { label: string; url: string }[];
    } | null;
  };
  summary: string;
  sections: {
    kind: (typeof SECTION_KINDS)[number];
    items: {
      title: string;
      org: string | null;
      location: string | null;
      startDate: string | null;
      endDate: string | null;
      isCurrent: boolean;
      bullets: string[];
    }[];
  }[];
  skills: string[];
}

function publicResume(doc: ResumeDoc, showContact: boolean): SharedResume {
  const { header } = doc;
  return {
    header: {
      fullName: header.fullName,
      headline: header.headline,
      contact: showContact
        ? {
            email: header.email,
            phone: header.phone,
            location: header.location,
            links: header.links.map((l) => ({ label: l.label, url: l.url })),
          }
        : null,
    },
    summary: doc.summary,
    sections: doc.sections.map((section) => ({
      kind: section.kind,
      items: section.items.map((item) => ({
        title: item.title,
        org: item.org,
        location: item.location,
        startDate: item.startDate,
        endDate: item.endDate,
        isCurrent: item.isCurrent,
        bullets: item.bullets.map((b) => b.text),
      })),
    })),
    skills: [...doc.skills],
  };
}

/** The sections a reviewer can comment on: those the resume actually has. */
export function commentSections(resume: SharedResume): ShareSection[] {
  const kinds = new Set(resume.sections.filter((s) => s.items.length > 0).map((s) => s.kind));
  return [
    "general",
    ...(resume.summary ? (["summary"] as const) : []),
    ...SECTION_KINDS.filter((k) => kinds.has(k)),
    ...(resume.skills.length > 0 ? (["skills"] as const) : []),
  ];
}

async function findLive(db: Db, token: string, now: Date) {
  if (!TOKEN.test(token)) return null;
  const [row] = await db
    .select({
      id: shareLinks.id,
      showContact: shareLinks.showContact,
      content: resumeVersions.content,
    })
    .from(shareLinks)
    .innerJoin(
      resumeVersions,
      and(
        eq(resumeVersions.id, shareLinks.resumeVersionId),
        eq(resumeVersions.ownerId, shareLinks.ownerId),
        eq(resumeVersions.status, "frozen"),
      ),
    )
    .where(live(token, now));
  if (!row) return null;
  const doc = ResumeDoc.safeParse(row.content);
  return doc.success ? { id: row.id, resume: publicResume(doc.data, row.showContact) } : null;
}

export interface SharedView {
  resume: SharedResume;
  /** False once the link has taken all the reviews or comments it can. */
  open: boolean;
}

/**
 * What `/r/[token]` shows. Unknown, malformed, expired and revoked tokens all give null, so the page
 * answers them with the same 404.
 */
export async function getSharedResume(
  db: Db,
  token: string,
  now = new Date(),
): Promise<SharedView | null> {
  const link = await findLive(db, token, now);
  if (!link) return null;
  const used = await usage(db, link.id);
  return {
    resume: link.resume,
    open: used.reviews < REVIEWS_PER_LINK && used.comments < COMMENTS_PER_LINK,
  };
}

const GONE = "This link is no longer available.";
const FULL = "This link has all the reviews it can take.";

/**
 * Keep a guest's review (S22). The link's row is locked first, so the rate limit and the caps hold
 * when submissions arrive together. A token that opens nothing writes nothing.
 */
export async function submitReview(
  db: Db,
  token: string,
  input: GuestReview,
  now = new Date(),
): Promise<Result<{ comments: number }>> {
  if (!TOKEN.test(token)) return fail("not_found", GONE);
  // Looked up without a lock first, so a guessed token never costs a transaction.
  const [found] = await db.select({ id: shareLinks.id }).from(shareLinks).where(live(token, now));
  if (!found) return fail("not_found", GONE);
  // A refusal returns rather than throws, so the attempt it counted stays counted.
  return db.transaction(async (tx) => {
    const [link] = await tx.select().from(shareLinks).where(live(token, now)).for("update");
    const shown = link ? await findLive(tx, token, now) : null;
    if (!link || !shown) return fail("not_found", GONE);

    const since = link.submitWindowAt;
    const fresh = !since || now.getTime() - since.getTime() >= SUBMIT_WINDOW_MS;
    if (!fresh && link.submitCount >= SUBMITS_PER_WINDOW) {
      return fail("limit", "Too many attempts. Wait 10 minutes, then send it again.");
    }
    await tx
      .update(shareLinks)
      .set({
        submitWindowAt: fresh ? now : since,
        submitCount: fresh ? 1 : link.submitCount + 1,
      })
      .where(eq(shareLinks.id, link.id));

    const sections = new Set(commentSections(shown.resume));
    if (input.comments.some((c) => !sections.has(c.section))) {
      return fail("validation", "That resume has no such section. Reload the page.");
    }
    const used = await usage(tx, link.id);
    if (used.reviews >= REVIEWS_PER_LINK) return fail("limit", FULL);
    const room = COMMENTS_PER_LINK - used.comments;
    if (input.comments.length > room) {
      return fail(
        "limit",
        room > 0 ? `Room left on this link, in comments: ${String(room)}. Remove some.` : FULL,
      );
    }

    const [review] = await tx
      .insert(reviews)
      .values({
        ownerId: link.ownerId,
        resumeVersionId: link.resumeVersionId,
        shareLinkId: link.id,
        type: "human",
        reviewerName: input.name,
        summary: "",
        items: [],
        createdAt: now,
      })
      .returning({ id: reviews.id });
    if (!review) throw new Error("review insert returned no row");
    await tx.insert(comments).values(
      // A millisecond apart, so they are read back in the order they were written.
      input.comments.map((c, i) => ({
        ownerId: link.ownerId,
        reviewId: review.id,
        section: c.section,
        text: c.text,
        createdAt: new Date(now.getTime() + i),
      })),
    );
    return ok({ comments: input.comments.length });
  });
}

export interface ShareLinkSummary {
  id: string;
  label: string;
  showContact: boolean;
  status: "active" | "expired" | "revoked";
  expiresAt: Date;
  revokedAt: Date | null;
  version: number;
  jobTitle: string | null;
  reviews: number;
  comments: number;
}

/** The owner's links, newest first, for one version or for all. */
export async function listShareLinks(
  db: Db,
  ownerId: string,
  { versionId }: { versionId?: string } = {},
  now = new Date(),
): Promise<ShareLinkSummary[]> {
  const rows = await db
    .select({
      id: shareLinks.id,
      label: shareLinks.label,
      showContact: shareLinks.showContact,
      expiresAt: shareLinks.expiresAt,
      revokedAt: shareLinks.revokedAt,
      version: resumeVersions.version,
      jobTitle: jobs.title,
    })
    .from(shareLinks)
    .innerJoin(resumeVersions, eq(resumeVersions.id, shareLinks.resumeVersionId))
    .leftJoin(jobs, eq(jobs.id, resumeVersions.jobId))
    .where(
      and(
        eq(shareLinks.ownerId, ownerId),
        versionId ? eq(shareLinks.resumeVersionId, versionId) : undefined,
      ),
    )
    .orderBy(desc(shareLinks.createdAt));
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      status: row.revokedAt ? "revoked" : row.expiresAt <= now ? "expired" : "active",
      ...(await usage(db, row.id)),
    })),
  );
}

export async function revokeShareLink(
  db: Db,
  ownerId: string,
  id: string,
  now = new Date(),
): Promise<Result<{ id: string }>> {
  const [row] = await db
    .update(shareLinks)
    .set({ revokedAt: now })
    .where(
      and(eq(shareLinks.id, id), eq(shareLinks.ownerId, ownerId), isNull(shareLinks.revokedAt)),
    )
    .returning({ id: shareLinks.id });
  return row ? ok(row) : fail("not_found", "That link is already gone. Reload the page.");
}

/** The versions a new link can point at. */
export async function listShareableVersions(db: Db, ownerId: string) {
  return db
    .select({ id: resumeVersions.id, version: resumeVersions.version, jobTitle: jobs.title })
    .from(resumeVersions)
    .leftJoin(jobs, eq(jobs.id, resumeVersions.jobId))
    .where(and(eq(resumeVersions.ownerId, ownerId), eq(resumeVersions.status, "frozen")))
    .orderBy(desc(resumeVersions.createdAt));
}

export interface HumanReview {
  id: string;
  reviewerName: string;
  linkLabel: string;
  createdAt: Date;
  comments: { id: string; section: ShareSection; text: string }[];
}

const isSection = (value: string): value is ShareSection =>
  (SHARE_SECTIONS as readonly string[]).includes(value);

/** What reviewers sent about a version, newest review first, comments in resume order. */
export async function listHumanReviews(
  db: Db,
  ownerId: string,
  versionId: string,
): Promise<HumanReview[]> {
  const rows = await db
    .select({
      id: reviews.id,
      reviewerName: reviews.reviewerName,
      linkLabel: shareLinks.label,
      createdAt: reviews.createdAt,
    })
    .from(reviews)
    .innerJoin(shareLinks, eq(shareLinks.id, reviews.shareLinkId))
    .where(
      and(
        eq(reviews.ownerId, ownerId),
        eq(reviews.resumeVersionId, versionId),
        eq(reviews.type, "human"),
      ),
    )
    .orderBy(desc(reviews.createdAt));
  if (rows.length === 0) return [];
  const all = await db
    .select({
      id: comments.id,
      reviewId: comments.reviewId,
      section: comments.section,
      text: comments.text,
    })
    .from(comments)
    .where(
      and(
        eq(comments.ownerId, ownerId),
        inArray(
          comments.reviewId,
          rows.map((r) => r.id),
        ),
      ),
    )
    .orderBy(asc(comments.createdAt), asc(comments.id));
  const order = (section: ShareSection) => SHARE_SECTIONS.indexOf(section);
  return rows.map((row) => ({
    ...row,
    reviewerName: row.reviewerName ?? "",
    comments: all
      .filter((c) => c.reviewId === row.id)
      .map((c) => ({
        id: c.id,
        section: isSection(c.section) ? c.section : ("general" as const),
        text: c.text,
      }))
      .sort((a, b) => order(a.section) - order(b.section)),
  }));
}
