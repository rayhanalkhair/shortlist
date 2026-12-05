import { createHash } from "node:crypto";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { AI_FEATURES, AI_PENDING_STALE_MS, GROQ_LIMITS } from "@/config/ai";
import { getLatestFit } from "@/features/fit/service";
import { getJob } from "@/features/jobs/service";
import { getBank } from "@/features/profile/service";
import { CHARS_PER_TOKEN } from "@/lib/ai/estimate";
import { toGroqSchema } from "@/lib/ai/json-schema";
import type { AiClient } from "@/lib/ai/types";
import { resumeVersions } from "@/lib/db/schema/index";
import { isUniqueViolation } from "@/lib/db/errors";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { buildDoc, resnapshot, tailorProfile } from "./build";
import { buildJobBlock, buildTailorInput, PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";
import { ResumeDoc, TailorResult, type ResumeEdit } from "./schema";
import { verifyResume } from "@/lib/verify/resume";

export type VersionRow = typeof resumeVersions.$inferSelect;

export interface Version {
  row: VersionRow;
  /** Null while the AI is still writing it. */
  doc: ResumeDoc | null;
}

/**
 * The tailor call claims its idempotency key by inserting the draft before the AI runs (spec §6.4).
 * Until the answer arrives, the row's content is this placeholder.
 */
const PENDING = { pending: true } as const;
const isPending = sql`${resumeVersions.content} ->> 'pending' = 'true'`;

const GONE = "That resume no longer exists.";
const FROZEN = "This version is frozen. Make a new version to change it.";
const WRITING = "This resume is still being written. Wait a moment, then reload.";
const BUSY = "Another version was made at the same moment. Try again.";

const STALE = "This draft changed since you opened it. Reload the page.";

/** Identifies the content a person was looking at, so nothing else is saved over or frozen. */
export const revisionOf = (doc: ResumeDoc): string =>
  createHash("sha256")
    .update(JSON.stringify(ResumeDoc.parse(doc)))
    .digest("hex");

const toVersion = (row: VersionRow): Version => {
  const parsed = ResumeDoc.safeParse(row.content);
  return { row, doc: parsed.success ? parsed.data : null };
};

const owned = (ownerId: string, id: string) =>
  and(eq(resumeVersions.id, id), eq(resumeVersions.ownerId, ownerId));

export async function getVersion(db: Db, ownerId: string, id: string): Promise<Version | null> {
  const [row] = await db.select().from(resumeVersions).where(owned(ownerId, id));
  return row ? toVersion(row) : null;
}

/** A job's versions, newest first. A call that died while writing is left out. */
export async function listVersions(db: Db, ownerId: string, jobId: string): Promise<Version[]> {
  const rows = await db
    .select()
    .from(resumeVersions)
    .where(and(eq(resumeVersions.ownerId, ownerId), eq(resumeVersions.jobId, jobId)))
    .orderBy(desc(resumeVersions.version));
  const cutoff = Date.now() - AI_PENDING_STALE_MS;
  const dead = (row: VersionRow) =>
    (row.content as { pending?: unknown }).pending === true && row.createdAt.getTime() <= cutoff;
  return rows.filter((row) => !dead(row)).map(toVersion);
}

async function nextVersion(db: Db, ownerId: string, jobId: string | null): Promise<number> {
  const [last] = await db
    .select({ max: sql<number | null>`max(${resumeVersions.version})` })
    .from(resumeVersions)
    .where(
      and(
        eq(resumeVersions.ownerId, ownerId),
        jobId === null ? sql`${resumeVersions.jobId} is null` : eq(resumeVersions.jobId, jobId),
      ),
    );
  return (last?.max ?? 0) + 1;
}

async function findByKey(db: Db, ownerId: string, key: string) {
  const [row] = await db
    .select({ id: resumeVersions.id, jobId: resumeVersions.jobId })
    .from(resumeVersions)
    .where(and(eq(resumeVersions.ownerId, ownerId), eq(resumeVersions.idempotencyKey, key)));
  return row ?? null;
}

/** Characters left for the profile once everything else in the request is counted. */
function profileBudget(jobBlock: string): number {
  const room = GROQ_LIMITS.maxRequestTokens - AI_FEATURES.tailor.maxOutputTokens - 100;
  const fixed =
    SYSTEM_PROMPT.length +
    JSON.stringify(toGroqSchema(TailorResult)).length +
    buildTailorInput(jobBlock, "").length;
  return Math.max(0, Math.floor(room * CHARS_PER_TOKEN) - fixed);
}

export interface Tailored {
  id: string;
  /** True when this key had already been used and no AI call was made. */
  existing: boolean;
}

/**
 * Write a resume for a job. A repeat with the same key returns the same row. Nothing is saved when
 * the call fails or when the answer claims something the bank cannot back.
 */
export async function tailorResume(
  db: Db,
  ai: AiClient,
  ownerId: string,
  { jobId, key }: { jobId: string; key: string },
): Promise<Result<Tailored>> {
  const job = await getJob(db, ownerId, jobId);
  if (!job) return fail("not_found", "That job no longer exists.");
  const repeat = (found: { id: string; jobId: string | null }): Result<Tailored> =>
    found.jobId === jobId
      ? ok({ id: found.id, existing: true })
      : fail("conflict", "Reload the page and try again.");

  // Rows left behind by a call that died would otherwise stay for ever.
  await db
    .delete(resumeVersions)
    .where(
      and(
        eq(resumeVersions.ownerId, ownerId),
        eq(resumeVersions.status, "draft"),
        isPending,
        lt(resumeVersions.createdAt, new Date(Date.now() - AI_PENDING_STALE_MS)),
      ),
    );

  const before = await findByKey(db, ownerId, key);
  if (before) return repeat(before);

  const bank = await getBank(db, ownerId);
  if (!bank.profile?.fullName) {
    return fail("validation", "Add your name in your profile details first.");
  }
  if (bank.items.length === 0) {
    return fail("validation", "Your profile has no entries. Add experience first.");
  }

  let claim: string;
  try {
    claim = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(resumeVersions)
        .values({
          ownerId,
          jobId,
          version: await nextVersion(tx, ownerId, jobId),
          content: PENDING,
          idempotencyKey: key,
        })
        .returning({ id: resumeVersions.id });
      if (!row) throw new Error("resume insert returned no row");
      return row.id;
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // The same key twice, or two tailors at once: only the first goes on to call the AI.
    const winner = await findByKey(db, ownerId, key);
    return winner ? repeat(winner) : fail("conflict", BUSY);
  }

  const release = () => db.delete(resumeVersions).where(and(owned(ownerId, claim), isPending));
  let saved = false;
  try {
    const latest = await getLatestFit(db, ownerId, jobId);
    const gaps = latest?.fit.requirements.filter((r) => r.status !== "met").map((r) => r.text);
    const jobBlock = buildJobBlock(job, gaps ?? []);
    const profile = tailorProfile(bank, latest?.fit.relevantItemIds ?? [], profileBudget(jobBlock));

    let aiCallId: string | null = null;
    const generated = await ai.generate({
      feature: "tailor",
      ownerId,
      targetId: jobId,
      promptVersion: PROMPT_VERSION,
      system: SYSTEM_PROMPT,
      input: buildTailorInput(jobBlock, profile.text),
      schema: TailorResult,
      onCall: (id) => (aiCallId = id),
    });
    if (!generated.ok) return generated;

    const built = buildDoc(generated.data, profile.aliases, bank);
    if (!built.ok) return built;
    const { errors, warnings } = verifyResume(built.data, bank);
    if (errors.length > 0) {
      return fail(
        "schema",
        `The AI wrote something your profile does not back, so nothing was saved. ${errors.slice(0, 3).join(" ")} Try again.`,
      );
    }

    const [row] = await db
      .update(resumeVersions)
      .set({ content: built.data, warnings, aiCallId })
      .where(and(owned(ownerId, claim), eq(resumeVersions.status, "draft"), isPending))
      .returning({ id: resumeVersions.id });
    if (!row) return fail("conflict", "That took too long and was discarded. Try again.");
    saved = true;
    return ok({ id: row.id, existing: false });
  } finally {
    if (!saved) await release();
  }
}

/** The row, locked for the rest of the transaction, if it is a finished draft. */
async function lockDraft(
  db: Db,
  ownerId: string,
  id: string,
): Promise<Result<{ row: VersionRow; doc: ResumeDoc }>> {
  const [row] = await db.select().from(resumeVersions).where(owned(ownerId, id)).for("update");
  if (!row) return fail("not_found", GONE);
  if (row.status === "frozen") return fail("conflict", FROZEN);
  const { doc } = toVersion(row);
  return doc ? ok({ row, doc }) : fail("conflict", WRITING);
}

function applyEdit(doc: ResumeDoc, edit: ResumeEdit): Result<ResumeDoc> {
  const stale = "The draft changed since you opened it. Reload the page.";
  const edits = new Map(edit.items.map((i) => [i.sourceItemId, i.bullets]));
  const stored = new Set(doc.sections.flatMap((s) => s.items.map((i) => i.sourceItemId)));
  if (edits.size !== edit.items.length || [...edits.keys()].some((id) => !stored.has(id))) {
    return fail("validation", stale);
  }

  const sections: ResumeDoc["sections"] = [];
  for (const section of doc.sections) {
    const items = [];
    for (const item of section.items) {
      const kept = edits.get(item.sourceItemId);
      if (!kept) continue;
      const bullets = [];
      const used = new Set<number>();
      for (const { index, text } of kept) {
        const original = item.bullets[index];
        if (!original || used.has(index)) return fail("validation", stale);
        used.add(index);
        bullets.push({ text, sourceBulletIds: original.sourceBulletIds });
      }
      items.push({ ...item, bullets });
    }
    if (items.length > 0) sections.push({ kind: section.kind, items });
  }
  const skills = new Map(edit.skills.map((s) => [s.toLowerCase(), s]));
  return ok({
    header: doc.header,
    summary: edit.summary,
    sections,
    skills: [...skills.values()],
  });
}

/** Edit a draft in place. It is checked against the bank again before anything is written. */
export async function saveDraft(
  db: Db,
  ownerId: string,
  id: string,
  edit: ResumeEdit,
  revision: string,
): Promise<Result<{ warnings: string[] }>> {
  return db.transaction(async (tx) => {
    const draft = await lockDraft(tx, ownerId, id);
    if (!draft.ok) return draft;
    if (revisionOf(draft.data.doc) !== revision) return fail("conflict", STALE);
    const edited = applyEdit(draft.data.doc, edit);
    if (!edited.ok) return edited;
    const bank = await getBank(tx, ownerId);
    const next = resnapshot(edited.data, bank);
    const { errors, warnings } = verifyResume(next, bank);
    if (errors.length > 0) return fail("validation", errors.slice(0, 3).join(" "));
    await tx.update(resumeVersions).set({ content: next, warnings }).where(owned(ownerId, id));
    return ok({ warnings });
  });
}

/** Freeze a draft: checked again, and every warning must be acknowledged. */
export async function freezeVersion(
  db: Db,
  ownerId: string,
  id: string,
  acknowledged: string[],
  revision: string,
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    const draft = await lockDraft(tx, ownerId, id);
    if (!draft.ok) return draft;
    if (revisionOf(draft.data.doc) !== revision) return fail("conflict", STALE);
    const { errors, warnings } = verifyResume(draft.data.doc, await getBank(tx, ownerId));
    if (errors.length > 0) return fail("validation", errors.slice(0, 3).join(" "));
    const seen = new Set(acknowledged.map((w) => w.toLowerCase()));
    const open = warnings.filter((w) => !seen.has(w.toLowerCase()));
    if (open.length > 0) {
      return fail("validation", `Confirm each warning first: ${open.join(", ")}.`);
    }
    await tx
      .update(resumeVersions)
      .set({ status: "frozen", frozenAt: new Date(), warnings })
      .where(owned(ownerId, id));
    return ok({ id });
  });
}

/**
 * Copy a frozen version into a new draft at the next number. If the bank no longer backs part of it,
 * the draft says so and cannot be frozen until that part is edited out (spec §6.5).
 */
export async function cloneVersion(
  db: Db,
  ownerId: string,
  id: string,
): Promise<Result<{ id: string }>> {
  try {
    return await db.transaction(async (tx) => {
      const source = await getVersion(tx, ownerId, id);
      if (!source?.doc) return fail("not_found", GONE);
      if (source.row.status !== "frozen") {
        return fail("conflict", "This version is still a draft. Edit it directly.");
      }
      const bank = await getBank(tx, ownerId);
      const content = resnapshot(source.doc, bank);
      const { warnings } = verifyResume(content, bank);
      const [row] = await tx
        .insert(resumeVersions)
        .values({
          ownerId,
          jobId: source.row.jobId,
          parentId: source.row.id,
          version: await nextVersion(tx, ownerId, source.row.jobId),
          locale: source.row.locale,
          template: source.row.template,
          content,
          warnings,
        })
        .returning({ id: resumeVersions.id });
      if (!row) throw new Error("clone insert returned no row");
      return ok(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("conflict", BUSY);
    throw error;
  }
}
