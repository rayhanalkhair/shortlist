import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { AiClient } from "@/lib/ai/types";
import { jobLeads, jobRuns, watchCompanies } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { fetchBoard } from "./feeds/boards";
import { fetchHimalayas } from "./feeds/himalayas";
import { fetchJobicy } from "./feeds/jobicy";
import { fetchRemoteOk } from "./feeds/remoteok";
import { FEED_TIMEOUT_MS, type FetchLike, type LeadInput } from "./feeds/types";
import type { MailSource } from "./email/gmail";
import { retryEmails } from "./email/retry";
import { syncMailbox } from "./email/sync";
import { getPrefs } from "./prefs/service";
import type { PrefsValues } from "./prefs/schema";
import { pruneLeads } from "./prune";
import { excludedBy } from "./triage/prefilter";
import { triageLeads } from "./triage/service";

/** A run stops starting work here and the next one goes on (spec §10.2). */
export const RUN_STOP_MS = 50_000;
/** A source started later than this could still be waiting when the run has to stop. */
const SOURCE_START_MS = RUN_STOP_MS - FEED_TIMEOUT_MS;
/** AI work comes last, is not started late, and is not waited for past the end of the run. */
const AI_START_MS = 30_000;
/** A dead run older than this has its sources asked again instead of resumed. */
const RESUME_MS = 3_600_000;
/** A `running` row this old belongs to a run that died (spec §12). */
export const STALE_RUN_MS = 10 * 60_000;
/** One fetch per source per run, and never two within an hour (Jobicy asks for this). */
export const SOURCE_GAP_MS = 3_600_000;
const LEVER_GAP_MS = 1000;
export const PER_SOURCE_MAX = 200;
const INSERT_BATCH = 50;

export interface RunDeps {
  ai: AiClient;
  /** Null until Gmail is set up. */
  mail: MailSource | null;
  fetcher?: FetchLike;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Resolves `reached` after `ms`, so a slow AI call cannot take the function with it. */
  deadline?: (ms: number) => Deadline;
}

export interface Deadline {
  reached: Promise<void>;
  cancel: () => void;
}

function timer(ms: number): Deadline {
  let id: ReturnType<typeof setTimeout> | undefined;
  const reached = new Promise<void>((resolve) => {
    id = setTimeout(resolve, ms);
  });
  return {
    reached,
    cancel: () => {
      clearTimeout(id);
    },
  };
}

export interface RunSummary {
  status: "done" | "partial";
  added: number;
  /** Postings past the per-source cap, not stored this time. */
  dropped: number;
  skipped: number;
  ranked: number;
  mailRead: number;
  pruned: number;
  /** The time budget ran out; the next run goes on. */
  stopped: boolean;
  failed: string[];
}

interface Cursor {
  /** Sources finished by this run, so a run that takes over from a dead one skips them. */
  done?: string[];
  /** When each source was last asked, in ms. */
  fetched?: Record<string, number>;
  /** Which AI work goes first next time: the background minute holds about one request. */
  aiFirst?: "mail" | "rank";
  failed?: string[];
}

interface Source {
  key: string;
  label: string;
  source: (typeof jobLeads.$inferSelect)["source"];
  lever: boolean;
  fetch: (fetcher?: FetchLike) => Promise<LeadInput[]>;
}

const FEEDS: Source[] = [
  {
    key: "himalayas",
    label: "Himalayas",
    source: "himalayas",
    lever: false,
    fetch: fetchHimalayas,
  },
  { key: "remoteok", label: "Remote OK", source: "remoteok", lever: false, fetch: fetchRemoteOk },
  { key: "jobicy", label: "Jobicy", source: "jobicy", lever: false, fetch: fetchJobicy },
];

async function sourcesFor(db: Db, ownerId: string, fetched: Record<string, number>) {
  const companies = await db
    .select()
    .from(watchCompanies)
    .where(and(eq(watchCompanies.ownerId, ownerId), eq(watchCompanies.active, true)))
    .orderBy(asc(watchCompanies.createdAt), asc(watchCompanies.id));
  const boards = companies.map((company): Source => ({
    key: `${company.ats}:${company.boardToken}`,
    label: company.name,
    source: company.ats,
    lever: company.ats === "lever",
    fetch: (fetcher) => fetchBoard(company, fetcher),
  }));
  // The longest unasked first, so what a run left out goes first in the next one.
  return [...FEEDS, ...boards].sort((a, b) => (fetched[a.key] ?? 0) - (fetched[b.key] ?? 0));
}

/** Upserts on (owner, source, external id): the same posting seen again adds nothing. */
async function storeLeads(
  db: Db,
  ownerId: string,
  source: Source["source"],
  leads: LeadInput[],
  prefs: PrefsValues,
  at: Date,
) {
  const unique = [...new Map(leads.map((l) => [l.externalId, l])).values()].filter(
    (lead) => !lead.expiresAt || lead.expiresAt > at,
  );
  // Past the cap, what the preferences keep goes first, then the newest.
  unique.sort(
    (a, b) =>
      Number(excludedBy(a, prefs) !== null) - Number(excludedBy(b, prefs) !== null) ||
      (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0),
  );
  const kept = unique.slice(0, PER_SOURCE_MAX);
  // Past the cap nothing is added, but a lead already here is still listed, so pruning spares it.
  const over = unique.slice(PER_SOURCE_MAX).map((l) => l.externalId);
  if (over.length > 0) {
    await db
      .update(jobLeads)
      .set({ lastSeenAt: at })
      .where(
        and(
          eq(jobLeads.ownerId, ownerId),
          eq(jobLeads.source, source),
          inArray(jobLeads.externalId, over),
        ),
      );
  }
  let added = 0;
  for (let i = 0; i < kept.length; i += INSERT_BATCH) {
    const batch = kept.slice(i, i + INSERT_BATCH);
    const known = await db
      .select({ id: jobLeads.externalId })
      .from(jobLeads)
      .where(
        and(
          eq(jobLeads.ownerId, ownerId),
          eq(jobLeads.source, source),
          inArray(
            jobLeads.externalId,
            batch.map((l) => l.externalId),
          ),
        ),
      );
    added += batch.length - known.length;
    await db
      .insert(jobLeads)
      .values(batch.map((lead) => ({ ...lead, ownerId, source, lastSeenAt: at })))
      .onConflictDoUpdate({
        target: [jobLeads.ownerId, jobLeads.source, jobLeads.externalId],
        // Status, score and the link to a job stay as they are.
        set: {
          url: sql`case when ${jobLeads.status} = 'promoted' then ${jobLeads.url} else excluded.url end`,
          title: sql`excluded.title`,
          company: sql`excluded.company`,
          location: sql`excluded.location`,
          snippet: sql`excluded.snippet`,
          description: sql`case when ${jobLeads.status} = 'promoted' then null else excluded.description end`,
          expiresAt: sql`excluded.expires_at`,
          lastSeenAt: sql`excluded.last_seen_at`,
        },
      });
  }
  return { added, dropped: unique.length - kept.length };
}

const running = (ownerId: string) =>
  and(eq(jobRuns.ownerId, ownerId), eq(jobRuns.kind, "intake"), eq(jobRuns.status, "running"));

/** The lock is the one `running` row (partial unique index). Null when another run holds it. */
async function claim(db: Db, ownerId: string, at: Date) {
  const [taken] = await db
    .update(jobRuns)
    .set({ startedAt: at })
    .where(and(running(ownerId), lt(jobRuns.startedAt, new Date(at.getTime() - STALE_RUN_MS))))
    .returning();
  if (taken) {
    const cursor = taken.cursor as Cursor;
    // `startedAt` is now this run's; the dead one's age shows in when it last asked a source.
    const lastAsked = Math.max(0, ...Object.values(cursor.fetched ?? {}));
    const recent = at.getTime() - lastAsked < RESUME_MS;
    return { id: taken.id, cursor: recent ? cursor : { ...cursor, done: [] } };
  }

  const before = ((await lastRun(db, ownerId))?.cursor ?? {}) as Cursor;
  const cursor: Cursor = {
    done: [],
    fetched: before.fetched ?? {},
    aiFirst: before.aiFirst ?? "mail",
  };
  const [row] = await db
    .insert(jobRuns)
    .values({ ownerId, kind: "intake", startedAt: at, cursor: { ...cursor } })
    .onConflictDoNothing()
    .returning({ id: jobRuns.id });
  return row ? { id: row.id, cursor } : null;
}

export async function lastRun(db: Db, ownerId: string) {
  const [row] = await db
    .select()
    .from(jobRuns)
    .where(and(eq(jobRuns.ownerId, ownerId), eq(jobRuns.kind, "intake")))
    .orderBy(desc(jobRuns.startedAt), desc(jobRuns.id))
    .limit(1);
  return row ?? null;
}

class LockLost extends Error {}

/**
 * The daily intake, also behind "Run now": mail, then each feed and watched company, then pruning,
 * then one round of background AI. Idempotent. A step that fails is named and the others go on.
 */
export async function runIntake(
  db: Db,
  ownerId: string,
  deps: RunDeps,
): Promise<Result<RunSummary>> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = now();
  const startedAt = new Date(start);
  const lock = await claim(db, ownerId, startedAt);
  if (!lock) return fail("conflict", "A run is already going. Wait for it to finish.");

  const cursor: Cursor = { ...lock.cursor, failed: [] };
  const done = new Set(cursor.done ?? []);
  const fetched = { ...cursor.fetched };
  const failed: string[] = [];
  const summary: Omit<RunSummary, "status" | "failed"> = {
    added: 0,
    dropped: 0,
    skipped: 0,
    ranked: 0,
    mailRead: 0,
    pruned: 0,
    stopped: false,
  };
  const elapsed = () => now() - start;

  /** Writes only while the lock is still this run's: a run that was taken over stops. */
  const save = async (values: Partial<typeof jobRuns.$inferInsert> = {}) => {
    const rows = await db
      .update(jobRuns)
      .set({ cursor: { ...cursor, done: [...done], fetched, failed }, ...values })
      .where(and(eq(jobRuns.id, lock.id), running(ownerId), eq(jobRuns.startedAt, startedAt)))
      .returning({ id: jobRuns.id });
    if (rows.length === 0) throw new LockLost();
  };
  const note = (label: string, error: unknown) => {
    failed.push(label);
    // The kind of error only: a message can carry what a stranger's server sent.
    console.error("intake step failed:", label, error instanceof Error ? error.name : "unknown");
  };

  try {
    if (deps.mail) {
      try {
        const synced = await syncMailbox(db, ownerId, deps.mail, () => elapsed() >= AI_START_MS);
        if (!synced.ok) failed.push("Mail");
      } catch (error) {
        note("Mail", error);
      }
      await save();
    }

    const prefs = await getPrefs(db, ownerId);
    let leverAt: number | null = null;
    for (const source of await sourcesFor(db, ownerId, fetched)) {
      if (done.has(source.key)) continue;
      const last = fetched[source.key];
      if (last !== undefined && now() - last < SOURCE_GAP_MS) {
        summary.skipped += 1;
        continue;
      }
      if (elapsed() >= SOURCE_START_MS) {
        summary.stopped = true;
        break;
      }
      if (source.lever) {
        const wait = leverAt === null ? 0 : LEVER_GAP_MS - (now() - leverAt);
        if (wait > 0) await sleep(wait);
        leverAt = now();
      }
      fetched[source.key] = now();
      // Recorded before the request: a run killed under it must not ask again at once.
      await save();
      try {
        const leads = await source.fetch(deps.fetcher);
        const stored = await storeLeads(db, ownerId, source.source, leads, prefs, new Date(now()));
        summary.added += stored.added;
        summary.dropped += stored.dropped;
        done.add(source.key);
      } catch (error) {
        note(source.label, error);
      }
      await save();
    }

    summary.pruned = await pruneLeads(db, ownerId, new Date(now()));

    const mailFirst = cursor.aiFirst !== "rank";
    cursor.aiFirst = mailFirst ? "rank" : "mail";
    // Saved before the work, so a step that keeps hanging does not go first every time.
    await save();
    const readMail = async () => {
      const stats = await retryEmails(db, deps.ai, ownerId, undefined, () => {
        return elapsed() >= AI_START_MS;
      });
      summary.mailRead = stats.extracted;
    };
    const rank = async () => {
      const ranked = await triageLeads(db, deps.ai, ownerId);
      if (ranked.ok) summary.ranked = ranked.data.scored;
      // A limit or a running twin only means later (D11).
      else if (ranked.error.code !== "limit" && ranked.error.code !== "conflict") {
        failed.push("Ranking");
      }
    };
    const steps = mailFirst
      ? ([
          ["Mail reading", readMail],
          ["Ranking", rank],
        ] as const)
      : ([
          ["Ranking", rank],
          ["Mail reading", readMail],
        ] as const);
    for (const [label, step] of steps) {
      if (elapsed() >= AI_START_MS) {
        summary.stopped = true;
        break;
      }
      const limit = (deps.deadline ?? timer)(RUN_STOP_MS - elapsed());
      try {
        // Abandoned work is safe: a mail keeps its progress and an AI claim goes stale.
        const finished = await Promise.race([
          step().then(() => true),
          limit.reached.then(() => false),
        ]);
        if (!finished) {
          summary.stopped = true;
          break;
        }
      } catch (error) {
        note(label, error);
      } finally {
        limit.cancel();
      }
    }

    const status = summary.stopped || failed.length > 0 ? "partial" : "done";
    const { stopped, ...counts } = summary;
    await save({
      status,
      finishedAt: new Date(now()),
      stats: { ...counts, stopped: stopped ? 1 : 0 },
    });
    return ok({ ...summary, status, failed });
  } catch (error) {
    if (error instanceof LockLost) {
      return fail("conflict", "Another run took over from this one.");
    }
    // Release the lock so the next run need not wait for it to go stale.
    await db
      .update(jobRuns)
      .set({ status: "failed", finishedAt: new Date(now()) })
      .where(and(eq(jobRuns.id, lock.id), eq(jobRuns.startedAt, startedAt)));
    throw error;
  }
}
