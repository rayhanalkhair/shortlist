import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { ResumeDoc, SECTION_KINDS } from "@/features/resumes/schema";
import { comments, resumeVersions, reviews, shareLinks } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import {
  COMMENTS_PER_LINK,
  LINK_DAYS,
  REVIEWS_PER_LINK,
  type ShareLinkInput,
  type ShareSection,
} from "./schema";

const DAY_MS = 86_400_000;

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
