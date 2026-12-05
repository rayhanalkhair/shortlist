import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AiClient } from "@/lib/ai/types";
import { fitAssessments, jobs } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { cleanJob, contentHash, hashTarget } from "./clean";
import {
  buildJobInput,
  JOB_MAX_CHARS,
  JOB_MIN_CHARS,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from "./prompt";
import { JobParse } from "./schema";
import { JOB_PAGE_MAX, JOB_PAGE_SIZE, type JobStatus } from "./status";

export type JobRow = typeof jobs.$inferSelect;

export interface SavedJob {
  jobId: string;
  /** True when the same post was already saved and no AI was used. */
  existing: boolean;
}

async function findByHash(db: Db, ownerId: string, hash: string): Promise<string | null> {
  const [row] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.ownerId, ownerId), eq(jobs.contentHash, hash)));
  return row?.id ?? null;
}

/**
 * Parse a pasted job post and save it (spec §6.2). The hash is checked first, so a repeat paste
 * opens the existing job without an AI call. The AI call's target is derived from the hash, so two
 * identical pastes at once make one call; the other gets `conflict`. A failure writes nothing.
 */
export async function parseJob(
  db: Db,
  ai: AiClient,
  ownerId: string,
  input: { text: string; sourceUrl: string | null },
): Promise<Result<SavedJob>> {
  // eslint-disable-next-line no-control-regex -- Postgres refuses NUL; strip control characters
  const raw = input.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (raw.length < JOB_MIN_CHARS) {
    return fail(
      "validation",
      `That is too short to be a job post. Paste at least ${String(JOB_MIN_CHARS)} characters.`,
    );
  }
  if (raw.length > JOB_MAX_CHARS) {
    return fail(
      "validation",
      `This post is over ${JOB_MAX_CHARS.toLocaleString("en-US")} characters. Remove the parts that are not about the job.`,
    );
  }

  const hash = contentHash(raw);
  const found = await findByHash(db, ownerId, hash);
  if (found) return ok({ jobId: found, existing: true });

  const target = hashTarget(hash);
  const generated = await ai.generate({
    feature: "parse_job",
    ownerId,
    targetId: target,
    promptVersion: PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    input: buildJobInput(raw),
    schema: JobParse,
  });
  if (!generated.ok) {
    // The other of two identical pastes may have finished in the meantime.
    const raced = await findByHash(db, ownerId, hash);
    return raced ? ok({ jobId: raced, existing: true }) : generated;
  }

  const clean = cleanJob(generated.data, raw);
  if (clean.title === null) {
    return fail("schema", "The AI could not find a job title in this post. Check the text.");
  }

  const [inserted] = await db
    .insert(jobs)
    .values({
      ...clean,
      title: clean.title,
      ownerId,
      rawText: raw,
      contentHash: hash,
      sourceUrl: input.sourceUrl,
    })
    .onConflictDoNothing({ target: [jobs.ownerId, jobs.contentHash] })
    .returning({ id: jobs.id });
  if (inserted) return ok({ jobId: inserted.id, existing: false });

  const winner = await findByHash(db, ownerId, hash);
  if (!winner) throw new Error("job insert conflicted but no row exists");
  return ok({ jobId: winner, existing: true });
}

export async function getJob(db: Db, ownerId: string, jobId: string): Promise<JobRow | null> {
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.ownerId, ownerId)));
  return row ?? null;
}

export interface JobListItem {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  workMode: JobRow["workMode"];
  quality: JobRow["quality"];
  status: JobStatus;
  updatedAt: Date;
  /** The latest fit score, or null when fit was never checked. */
  score: number | null;
}

export interface JobPage {
  rows: JobListItem[];
  total: number;
  page: number;
  pageCount: number;
  /** Jobs per status, ignoring the filter. */
  counts: Partial<Record<JobStatus, number>>;
}

/** The tracker: newest change first, 25 per page (never more than 100), optionally one status. */
export async function listJobs(
  db: Db,
  ownerId: string,
  options: { status?: JobStatus | null; page?: number; pageSize?: number } = {},
): Promise<JobPage> {
  const size = Math.min(
    JOB_PAGE_MAX,
    Math.max(1, Math.trunc(options.pageSize ?? JOB_PAGE_SIZE) || JOB_PAGE_SIZE),
  );

  const grouped = await db
    .select({ status: jobs.status, count: sql<number>`count(*)::int` })
    .from(jobs)
    .where(eq(jobs.ownerId, ownerId))
    .groupBy(jobs.status);
  const counts: JobPage["counts"] = {};
  for (const g of grouped) counts[g.status] = g.count;

  const total = options.status
    ? (counts[options.status] ?? 0)
    : grouped.reduce((sum, g) => sum + g.count, 0);
  const pageCount = Math.max(1, Math.ceil(total / size));
  // A page past the end (or nonsense) shows the nearest real page.
  const page = Math.min(pageCount, Math.max(1, Math.trunc(options.page ?? 1) || 1));

  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      company: jobs.company,
      location: jobs.location,
      workMode: jobs.workMode,
      quality: jobs.quality,
      status: jobs.status,
      updatedAt: jobs.updatedAt,
      score: sql<number | null>`(select ${fitAssessments.score} from ${fitAssessments}
        where ${fitAssessments.jobId} = ${jobs}.${sql.identifier("id")}
          and ${fitAssessments.ownerId} = ${ownerId}
        order by ${fitAssessments.createdAt} desc limit 1)`,
    })
    .from(jobs)
    .where(
      and(eq(jobs.ownerId, ownerId), options.status ? eq(jobs.status, options.status) : undefined),
    )
    .orderBy(desc(jobs.updatedAt), desc(jobs.id))
    .limit(size)
    .offset((page - 1) * size);

  return { rows, total, page, pageCount, counts };
}

/**
 * Change where an application stands. The first time it is "applied", the date is stamped.
 * "applying" is where a saved job goes next, never a way back from later (spec §12).
 */
export async function setJobStatus(
  db: Db,
  ownerId: string,
  jobId: string,
  status: JobStatus,
): Promise<Result<{ status: JobStatus; appliedAt: Date | null }>> {
  const now = new Date();
  const [row] = await db
    .update(jobs)
    .set({
      status,
      updatedAt: now,
      ...(status === "applied" && {
        appliedAt: sql`coalesce(${jobs.appliedAt}, ${now.toISOString()}::timestamptz)`,
      }),
    })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.ownerId, ownerId),
        status === "applying" ? inArray(jobs.status, ["saved", "applying"]) : undefined,
      ),
    )
    .returning({ status: jobs.status, appliedAt: jobs.appliedAt });
  if (row) return ok(row);
  return status === "applying" && (await getJob(db, ownerId, jobId))
    ? fail("conflict", "Only a saved job can move to Applying. Reload the page.")
    : fail("not_found", "That job no longer exists.");
}

/**
 * "I submitted it" from the apply kit. Only a job not yet further along moves to applied, so a page
 * left open cannot pull an interview back. The status is checked by the update itself.
 */
export async function submitApplication(
  db: Db,
  ownerId: string,
  jobId: string,
): Promise<Result<{ status: JobStatus; appliedAt: Date | null }>> {
  const now = new Date();
  const [row] = await db
    .update(jobs)
    .set({
      status: "applied",
      updatedAt: now,
      appliedAt: sql`coalesce(${jobs.appliedAt}, ${now.toISOString()}::timestamptz)`,
    })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.ownerId, ownerId),
        inArray(jobs.status, ["saved", "applying", "applied"]),
      ),
    )
    .returning({ status: jobs.status, appliedAt: jobs.appliedAt });
  if (row) return ok(row);
  return (await getJob(db, ownerId, jobId))
    ? fail("conflict", "This job has moved on since the page was opened. Reload the page.")
    : fail("not_found", "That job no longer exists.");
}
