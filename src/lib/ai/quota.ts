import { and, eq, gte, inArray, lt, notInArray, sql } from "drizzle-orm";
import {
  AI_FEATURES,
  AI_PENDING_STALE_MS,
  AUDIO_LIMITS,
  BACKGROUND_LIMITS,
  GROQ_LIMITS,
} from "@/config/ai";
import { aiCalls, type AudioFeature, type TextAiFeature } from "@/lib/db/schema";
import { isUniqueViolation } from "@/lib/db/errors";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { insertPending, type ReserveArgs } from "./calls";

/**
 * The quota guard (spec §5). Groq's free-tier limits are per model and per organisation, so every
 * check counts ALL owners' calls for that model, never just the caller's.
 *
 * Counted: every row except `blocked_quota` (never sent) and `rate_limited` (a 429 consumed no
 * quota). Finished rows count at their real `total_tokens`; pending and failed-without-usage rows
 * count at their estimate, which is the conservative choice.
 */
const UNCOUNTED_STATUSES = ["blocked_quota", "rate_limited"] as const;

/** Namespace for the per-model advisory lock (arbitrary, just distinct from other lock users). */
const LOCK_NAMESPACE = 7101;

/** Derived from the feature, so a caller cannot choose its own priority. */
export type Priority = "interactive" | "background";

const BACKGROUND_FEATURES = Object.entries(AI_FEATURES)
  .filter(([, config]) => config.background)
  .map(([feature]) => feature);

export const priorityOf = (feature: TextAiFeature): Priority =>
  AI_FEATURES[feature].background ? "background" : "interactive";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export interface Usage {
  minuteTokens: number;
  minuteCalls: number;
  dayTokens: number;
  dayCalls: number;
  /** The part of the tokens above that background features used. */
  backgroundDayTokens: number;
  backgroundMinuteTokens: number;
}

export type QuotaReason =
  | "input_too_large"
  | "day_tokens"
  | "day_requests"
  | "minute_tokens"
  | "minute_requests"
  | "background_day"
  | "background_minute";

export type QuotaDecision =
  { ok: true } | { ok: false; reason: QuotaReason; message: string; resetsAt: Date | null };

export const startOfUtcDay = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** The day resets at 00:00 UTC, which is 07:00 WIB. UTC has no DST, so a day is always 24 hours. */
export const nextUtcMidnight = (now: Date) => new Date(startOfUtcDay(now).getTime() + DAY_MS);

/**
 * Pure decision. Day limits are checked before minute limits so the message is truthful: if the
 * day is full, "try again in a minute" would be wrong.
 */
export function evaluateQuota(
  est: number,
  usage: Usage,
  now: Date,
  priority: Priority = "interactive",
): QuotaDecision {
  const L = GROQ_LIMITS;
  const dayBlock = (reason: QuotaReason): QuotaDecision => ({
    ok: false,
    reason,
    message: "The daily AI limit is reached. It resets at 07:00 WIB.",
    resetsAt: nextUtcMidnight(now),
  });
  const minuteBlock = (reason: QuotaReason): QuotaDecision => ({
    ok: false,
    reason,
    message: "The AI limit for this minute is reached. Try again in a minute.",
    resetsAt: null,
  });

  const background = priority === "background";
  const maxRequest = background ? BACKGROUND_LIMITS.tokensPerMinute : L.maxRequestTokens;
  if (est > maxRequest) {
    return {
      ok: false,
      reason: "input_too_large",
      message: "This is too long for one AI request. Shorten the text and try again.",
      resetsAt: null,
    };
  }
  if (usage.dayTokens + est > L.tokensPerDay) return dayBlock("day_tokens");
  if (usage.dayCalls >= L.requestsPerDay) return dayBlock("day_requests");
  if (usage.minuteTokens + est > L.tokensPerMinute) return minuteBlock("minute_tokens");
  if (usage.minuteCalls >= L.requestsPerMinute) return minuteBlock("minute_requests");
  // A background caller that hears no defers: its item stays queued for the next run (D11).
  if (background) {
    if (usage.backgroundDayTokens + est > BACKGROUND_LIMITS.tokensPerDay) {
      return dayBlock("background_day");
    }
    if (usage.backgroundMinuteTokens + est > BACKGROUND_LIMITS.tokensPerMinute) {
      return minuteBlock("background_minute");
    }
  }
  return { ok: true };
}

/** What this model has used today and in the last 60 seconds, across all owners. */
export async function readUsage(db: Pick<Db, "select">, model: string, now: Date): Promise<Usage> {
  const minuteStart = new Date(now.getTime() - MINUTE_MS).toISOString();
  const tokens = sql`coalesce(${aiCalls.totalTokens}, ${aiCalls.estTokens})`;
  const inMinute = sql`${aiCalls.createdAt} > ${minuteStart}::timestamptz`;
  const isBackground = inArray(aiCalls.feature, BACKGROUND_FEATURES);
  const [row] = await db
    .select({
      dayTokens: sql<number>`coalesce(sum(${tokens}), 0)::int`,
      dayCalls: sql<number>`count(*)::int`,
      minuteTokens: sql<number>`coalesce(sum(case when ${inMinute} then ${tokens} else 0 end), 0)::int`,
      minuteCalls: sql<number>`(count(*) filter (where ${inMinute}))::int`,
      backgroundDayTokens: sql<number>`coalesce(sum(case when ${isBackground} then ${tokens} else 0 end), 0)::int`,
      backgroundMinuteTokens: sql<number>`coalesce(sum(case when ${isBackground} and ${inMinute} then ${tokens} else 0 end), 0)::int`,
    })
    .from(aiCalls)
    .where(
      and(
        eq(aiCalls.model, model),
        gte(aiCalls.createdAt, startOfUtcDay(now)),
        notInArray(aiCalls.status, [...UNCOUNTED_STATUSES]),
      ),
    );
  return (
    row ?? {
      dayTokens: 0,
      dayCalls: 0,
      minuteTokens: 0,
      minuteCalls: 0,
      backgroundDayTokens: 0,
      backgroundMinuteTokens: 0,
    }
  );
}

/** What an audio model has used: seconds in the day and the hour, and calls in the day and minute. */
export interface AudioUsage {
  daySeconds: number;
  hourSeconds: number;
  dayCalls: number;
  minuteCalls: number;
}

export type AudioQuotaReason =
  | "audio_too_long"
  | "audio_day_seconds"
  | "audio_day_requests"
  | "audio_hour_seconds"
  | "audio_minute_requests";

const HOUR_MS = 3_600_000;

/** Same shape of decision as `evaluateQuota`, for the seconds and requests of an audio model. */
export function evaluateAudioQuota(
  feature: AudioFeature,
  estSeconds: number,
  usage: AudioUsage,
  now: Date,
): QuotaDecision {
  const L = AUDIO_LIMITS[feature];
  const block = (reason: AudioQuotaReason, day: boolean): QuotaDecision => ({
    ok: false,
    reason: reason as QuotaReason,
    message: day
      ? "The daily voice limit is reached. It resets at 07:00 WIB. You can type instead."
      : "The voice limit for now is reached. Try again in a few minutes, or type instead.",
    resetsAt: day ? nextUtcMidnight(now) : null,
  });
  if (estSeconds > AUDIO_LIMITS.maxAnswerSeconds) {
    return {
      ok: false,
      reason: "audio_too_long" as QuotaReason,
      message: "That recording is too long. Keep an answer under two minutes.",
      resetsAt: null,
    };
  }
  if (usage.daySeconds + estSeconds > L.secondsPerDay) return block("audio_day_seconds", true);
  if (usage.dayCalls >= L.requestsPerDay) return block("audio_day_requests", true);
  if (usage.hourSeconds + estSeconds > L.secondsPerHour) return block("audio_hour_seconds", false);
  if (usage.minuteCalls >= L.requestsPerMinute) return block("audio_minute_requests", false);
  return { ok: true };
}

/** What this audio model has used today, in the last hour and the last minute, across all owners. */
export async function readAudioUsage(
  db: Pick<Db, "select">,
  model: string,
  now: Date,
): Promise<AudioUsage> {
  const minuteStart = new Date(now.getTime() - MINUTE_MS).toISOString();
  const hourStart = new Date(now.getTime() - HOUR_MS).toISOString();
  const dayStart = startOfUtcDay(now);
  // Just after midnight the hour and the minute reach into yesterday, so read from the earlier of
  // the two starts and count the day's totals only from today.
  const from = new Date(Math.min(dayStart.getTime(), now.getTime() - HOUR_MS));
  const seconds = sql`coalesce(${aiCalls.audioSeconds}, 0)`;
  const today = sql`${aiCalls.createdAt} >= ${dayStart.toISOString()}::timestamptz`;
  const [row] = await db
    .select({
      daySeconds: sql<number>`coalesce(sum(case when ${today} then ${seconds} else 0 end), 0)::int`,
      hourSeconds: sql<number>`coalesce(sum(case when ${aiCalls.createdAt} > ${hourStart}::timestamptz then ${seconds} else 0 end), 0)::int`,
      dayCalls: sql<number>`(count(*) filter (where ${today}))::int`,
      minuteCalls: sql<number>`(count(*) filter (where ${aiCalls.createdAt} > ${minuteStart}::timestamptz))::int`,
    })
    .from(aiCalls)
    .where(
      and(
        eq(aiCalls.model, model),
        gte(aiCalls.createdAt, from),
        notInArray(aiCalls.status, [...UNCOUNTED_STATUSES]),
      ),
    );
  return row ?? { daySeconds: 0, hourSeconds: 0, dayCalls: 0, minuteCalls: 0 };
}

type Decide = (tx: Pick<Db, "select">, at: Date) => Promise<QuotaDecision>;

/**
 * Lock, reap, decide, write: the one transaction every reservation runs (see `reserveWithQuota`).
 */
async function reserveGuarded(
  db: Db,
  args: ReserveArgs,
  now: Date | undefined,
  decide: Decide,
): Promise<Result<{ id: string }>> {
  try {
    return await db.transaction(
      async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(${LOCK_NAMESPACE}, hashtext(${args.model}))`,
        );
        const at = now ?? new Date();
        await tx
          .update(aiCalls)
          .set({ status: "upstream_error", errorCode: "abandoned" })
          .where(
            and(
              eq(aiCalls.model, args.model),
              eq(aiCalls.status, "pending"),
              lt(aiCalls.createdAt, new Date(at.getTime() - AI_PENDING_STALE_MS)),
            ),
          );
        const decision = await decide(tx, at);
        if (!decision.ok) {
          await tx.insert(aiCalls).values({
            ...args,
            status: "blocked_quota",
            errorCode: decision.reason,
            createdAt: at,
          });
          return fail("limit", decision.message, decision.resetsAt?.toISOString());
        }
        return ok({ id: await insertPending(tx, args, at) });
      },
      { isolationLevel: "read committed" },
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail("conflict", "This is already being processed. Wait for it to finish.");
    }
    throw error;
  }
}

/**
 * Check the limits and write the `pending` row in ONE transaction, serialised per model by an
 * advisory lock. That is what stops two parallel calls from both passing a nearly full window:
 * the second one waits, then sees the first one's pending row in its sums.
 *
 * Refusals are recorded as `blocked_quota` rows (visible, but not counted). A duplicate pending
 * call for the same owner, feature and target returns `conflict`. Pending rows left by dead calls
 * (older than `AI_PENDING_STALE_MS`) are closed as `abandoned` first, so they cannot block retries.
 *
 * Correctness depends on READ COMMITTED: after waiting for the lock, the usage read must see the
 * previous holder's pending row. The isolation level is therefore pinned, not left to defaults.
 * The clock is read after the lock is held, so waiting for it never ages a row out of its window.
 * `now` is only for tests.
 */
export function reserveWithQuota(
  db: Db,
  args: ReserveArgs & { feature: TextAiFeature },
  now?: Date,
): Promise<Result<{ id: string }>> {
  return reserveGuarded(db, args, now, async (tx, at) =>
    evaluateQuota(
      args.estTokens,
      await readUsage(tx, args.model, at),
      at,
      priorityOf(args.feature),
    ),
  );
}

/** The same guard for speech to text and text to speech, counted in seconds of audio. */
export function reserveAudioWithQuota(
  db: Db,
  args: ReserveArgs & { feature: AudioFeature; audioSeconds: number },
  now?: Date,
): Promise<Result<{ id: string }>> {
  return reserveGuarded(db, args, now, async (tx, at) =>
    evaluateAudioQuota(
      args.feature,
      args.audioSeconds,
      await readAudioUsage(tx, args.model, at),
      at,
    ),
  );
}
