import { createHash } from "node:crypto";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { AI_FEATURES, AI_PENDING_STALE_MS, GROQ_LIMITS } from "@/config/ai";
import { getJob, type JobRow } from "@/features/jobs/service";
import { getBank } from "@/features/profile/service";
import { resumeOutline } from "@/features/resumes/outline";
import { buildJobBlock } from "@/features/resumes/prompt";
import { listVersions } from "@/features/resumes/service";
import { CHARS_PER_TOKEN } from "@/lib/ai/estimate";
import { toGroqSchema } from "@/lib/ai/json-schema";
import type { AiClient } from "@/lib/ai/types";
import { isUniqueViolation } from "@/lib/db/errors";
import { coverLetters } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { verifyLetter } from "@/lib/verify/letter";
import { buildLetter, letterHeader, stillBacked } from "./build";
import { buildLetterInput, PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";
import { CoverLetterDoc, CoverLetterResult, type LetterEdit } from "./schema";

export type LetterRow = typeof coverLetters.$inferSelect;

export interface Letter {
  row: LetterRow;
  /** Null while the AI is still writing it. */
  doc: CoverLetterDoc | null;
}

/** The idempotency key is claimed with this placeholder before the AI runs, as for resumes. */
const PENDING = { pending: true } as const;
const isPending = sql`${coverLetters.content} ->> 'pending' = 'true'`;

const GONE = "That cover letter no longer exists.";
const FROZEN = "This cover letter is frozen and cannot be changed.";
const WRITING = "This cover letter is still being written. Wait a moment, then reload.";
const BUSY = "Another cover letter was made at the same moment. Try again.";
const STALE = "This draft changed since you opened it. Reload the page.";

/** Identifies the content a person was looking at, so nothing else is saved over or frozen. */
export const letterRevision = (doc: CoverLetterDoc): string =>
  createHash("sha256")
    .update(JSON.stringify(CoverLetterDoc.parse(doc)))
    .digest("hex");

const toLetter = (row: LetterRow): Letter => {
  const parsed = CoverLetterDoc.safeParse(row.content);
  return { row, doc: parsed.success ? parsed.data : null };
};

const owned = (ownerId: string, id: string) =>
  and(eq(coverLetters.id, id), eq(coverLetters.ownerId, ownerId));

export async function getLetter(db: Db, ownerId: string, id: string): Promise<Letter | null> {
  const [row] = await db.select().from(coverLetters).where(owned(ownerId, id));
  return row ? toLetter(row) : null;
}

/** A job's letters, newest first. A call that died while writing is left out. */
export async function listLetters(db: Db, ownerId: string, jobId: string): Promise<Letter[]> {
  const rows = await db
    .select()
    .from(coverLetters)
    .where(and(eq(coverLetters.ownerId, ownerId), eq(coverLetters.jobId, jobId)))
    .orderBy(desc(coverLetters.version));
  const cutoff = Date.now() - AI_PENDING_STALE_MS;
  const dead = (row: LetterRow) =>
    (row.content as { pending?: unknown }).pending === true && row.createdAt.getTime() <= cutoff;
  return rows.filter((row) => !dead(row)).map(toLetter);
}

async function nextVersion(db: Db, ownerId: string, jobId: string): Promise<number> {
  const [last] = await db
    .select({ max: sql<number | null>`max(${coverLetters.version})` })
    .from(coverLetters)
    .where(and(eq(coverLetters.ownerId, ownerId), eq(coverLetters.jobId, jobId)));
  return (last?.max ?? 0) + 1;
}

async function findByKey(db: Db, ownerId: string, key: string) {
  const [row] = await db
    .select({ id: coverLetters.id, jobId: coverLetters.jobId })
    .from(coverLetters)
    .where(and(eq(coverLetters.ownerId, ownerId), eq(coverLetters.idempotencyKey, key)));
  return row ?? null;
}

/** Characters left for the resume once everything else in the request is counted. */
function resumeBudget(jobBlock: string, name: string): number {
  const room = GROQ_LIMITS.maxRequestTokens - AI_FEATURES.cover_letter.maxOutputTokens - 100;
  const fixed =
    SYSTEM_PROMPT.length +
    JSON.stringify(toGroqSchema(CoverLetterResult)).length +
    buildLetterInput(jobBlock, name, "").length;
  return Math.max(0, Math.floor(room * CHARS_PER_TOKEN) - fixed);
}

export interface Generated {
  id: string;
  /** True when this key had already been used and no AI call was made. */
  existing: boolean;
}

/**
 * Write a cover letter for a job from its newest frozen resume. A repeat with the same key returns
 * the same row. Nothing is saved when the call fails or the answer claims something the bank cannot
 * back.
 */
export async function generateLetter(
  db: Db,
  ai: AiClient,
  ownerId: string,
  { jobId, key }: { jobId: string; key: string },
): Promise<Result<Generated>> {
  const job = await getJob(db, ownerId, jobId);
  if (!job) return fail("not_found", "That job no longer exists.");
  const repeat = (found: { id: string; jobId: string }): Result<Generated> =>
    found.jobId === jobId
      ? ok({ id: found.id, existing: true })
      : fail("conflict", "Reload the page and try again.");

  await db
    .delete(coverLetters)
    .where(
      and(
        eq(coverLetters.ownerId, ownerId),
        eq(coverLetters.status, "draft"),
        isPending,
        lt(coverLetters.createdAt, new Date(Date.now() - AI_PENDING_STALE_MS)),
      ),
    );

  const before = await findByKey(db, ownerId, key);
  if (before) return repeat(before);

  const resume = (await listVersions(db, ownerId, jobId)).find((v) => v.row.status === "frozen");
  if (!resume?.doc) return fail("validation", "Freeze a resume for this job first.");
  const bank = await getBank(db, ownerId);
  const header = letterHeader(bank);
  if (!header?.fullName) {
    return fail("validation", "Add your name in your profile details first.");
  }

  let claim: string;
  try {
    claim = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(coverLetters)
        .values({
          ownerId,
          jobId,
          resumeVersionId: resume.row.id,
          version: await nextVersion(tx, ownerId, jobId),
          content: PENDING,
          idempotencyKey: key,
        })
        .returning({ id: coverLetters.id });
      if (!row) throw new Error("cover letter insert returned no row");
      return row.id;
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const winner = await findByKey(db, ownerId, key);
    return winner ? repeat(winner) : fail("conflict", BUSY);
  }

  let saved = false;
  try {
    const jobBlock = buildJobBlock(job, []);
    const outline = resumeOutline(
      stillBacked(resume.doc, bank),
      resumeBudget(jobBlock, header.fullName),
    );

    let aiCallId: string | null = null;
    const generated = await ai.generate({
      feature: "cover_letter",
      ownerId,
      targetId: jobId,
      promptVersion: PROMPT_VERSION,
      system: SYSTEM_PROMPT,
      input: buildLetterInput(jobBlock, header.fullName, outline.text),
      schema: CoverLetterResult,
      onCall: (id) => (aiCallId = id),
    });
    if (!generated.ok) return generated;

    const built = buildLetter(generated.data, outline.items, bank);
    if (!built.ok) return built;
    const { errors, warnings } = verifyLetter(built.data, bank, job);
    if (errors.length > 0) {
      return fail(
        "schema",
        `The AI wrote something your profile does not back, so nothing was saved. ${errors.slice(0, 3).join(" ")} Try again.`,
      );
    }

    const [row] = await db
      .update(coverLetters)
      .set({ content: built.data, warnings, aiCallId })
      .where(and(owned(ownerId, claim), eq(coverLetters.status, "draft"), isPending))
      .returning({ id: coverLetters.id });
    if (!row) return fail("conflict", "That took too long and was discarded. Try again.");
    saved = true;
    return ok({ id: row.id, existing: false });
  } finally {
    if (!saved) await db.delete(coverLetters).where(and(owned(ownerId, claim), isPending));
  }
}

/** The row, locked for the rest of the transaction, if it is a finished draft, with its job. */
async function lockDraft(
  db: Db,
  ownerId: string,
  id: string,
): Promise<Result<{ doc: CoverLetterDoc; job: JobRow }>> {
  const [row] = await db.select().from(coverLetters).where(owned(ownerId, id)).for("update");
  if (!row) return fail("not_found", GONE);
  if (row.status === "frozen") return fail("conflict", FROZEN);
  const { doc } = toLetter(row);
  if (!doc) return fail("conflict", WRITING);
  const job = await getJob(db, ownerId, row.jobId);
  return job ? ok({ doc, job }) : fail("not_found", GONE);
}

/** Edit a draft in place. It is checked against the bank again before anything is written. */
export async function saveLetter(
  db: Db,
  ownerId: string,
  id: string,
  edit: LetterEdit,
  revision: string,
): Promise<Result<{ warnings: string[] }>> {
  return db.transaction(async (tx) => {
    const draft = await lockDraft(tx, ownerId, id);
    if (!draft.ok) return draft;
    const { doc, job } = draft.data;
    if (letterRevision(doc) !== revision) return fail("conflict", STALE);

    const used = new Set<number>();
    const paragraphs: CoverLetterDoc["paragraphs"] = [];
    for (const { index, text } of edit.paragraphs) {
      const original = doc.paragraphs[index];
      if (!original || used.has(index)) return fail("validation", STALE);
      used.add(index);
      paragraphs.push({ text, sourceIds: original.sourceIds });
    }
    const bank = await getBank(tx, ownerId);
    const next: CoverLetterDoc = {
      header: letterHeader(bank) ?? doc.header,
      greeting: edit.greeting,
      paragraphs,
      closing: edit.closing,
    };
    const { errors, warnings } = verifyLetter(next, bank, job);
    if (errors.length > 0) return fail("validation", errors.slice(0, 3).join(" "));
    await tx.update(coverLetters).set({ content: next, warnings }).where(owned(ownerId, id));
    return ok({ warnings });
  });
}

/** Freeze a draft: checked again, and every warning must be acknowledged. */
export async function freezeLetter(
  db: Db,
  ownerId: string,
  id: string,
  acknowledged: string[],
  revision: string,
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    const draft = await lockDraft(tx, ownerId, id);
    if (!draft.ok) return draft;
    const { doc, job } = draft.data;
    if (letterRevision(doc) !== revision) return fail("conflict", STALE);
    const { errors, warnings } = verifyLetter(doc, await getBank(tx, ownerId), job);
    if (errors.length > 0) return fail("validation", errors.slice(0, 3).join(" "));
    const seen = new Set(acknowledged.map((w) => w.toLowerCase()));
    const open = warnings.filter((w) => !seen.has(w.toLowerCase()));
    if (open.length > 0) {
      return fail("validation", `Confirm each warning first: ${open.join(", ")}.`);
    }
    await tx
      .update(coverLetters)
      .set({ status: "frozen", frozenAt: new Date(), warnings })
      .where(owned(ownerId, id));
    return ok({ id });
  });
}
