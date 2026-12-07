import { and, eq, inArray } from "drizzle-orm";
import { AI_FEATURES, GROQ_LIMITS } from "@/config/ai";
import { compactProfile } from "@/features/fit/compact";
import { getLatestFit } from "@/features/fit/service";
import { getJob, type JobRow } from "@/features/jobs/service";
import { getBank, type Bank } from "@/features/profile/service";
import { buildJobBlock } from "@/features/resumes/prompt";
import { CHARS_PER_TOKEN } from "@/lib/ai/estimate";
import { resolveCitations } from "@/lib/ai/aliases";
import { toGroqSchema } from "@/lib/ai/json-schema";
import type { AiClient } from "@/lib/ai/types";
import { applicationAnswers } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import type { Verdict } from "@/lib/verify/text";
import { verifyWhy } from "@/lib/verify/why";
import { buildWhyInput, PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";
import { WHY_KEYS, WHY_MAX_CHARS, WhyAnswersResult, type WhyKey } from "./schema";

export type ApplicationAnswerRow = typeof applicationAnswers.$inferSelect;

export interface WhyAnswer {
  id: string;
  key: WhyKey;
  text: string;
  source: ApplicationAnswerRow["source"];
  /** Checked against the profile and the post as they are now. */
  verdict: Verdict;
}

const GONE = "That answer no longer exists.";
const EDITED = "You edited one of these answers. Confirm that writing again may replace it.";

const jobRows = (db: Db, ownerId: string, jobId: string) =>
  db
    .select()
    .from(applicationAnswers)
    .where(
      and(
        eq(applicationAnswers.ownerId, ownerId),
        eq(applicationAnswers.jobId, jobId),
        inArray(applicationAnswers.key, [...WHY_KEYS]),
      ),
    );

export async function getWhyAnswers(db: Db, ownerId: string, job: JobRow): Promise<WhyAnswer[]> {
  const rows = await jobRows(db, ownerId, job.id);
  if (rows.length === 0) return [];
  const bank = await getBank(db, ownerId);
  return WHY_KEYS.flatMap((key) => {
    const row = rows.find((r) => r.key === key);
    if (!row) return [];
    const verdict = verifyWhy(row.text, bank, job, null);
    return [{ id: row.id, key, text: row.text, source: row.source, verdict }];
  });
}

/** The entries the fit check found relevant, or all of them when there is none. */
async function shownProfile(db: Db, ownerId: string, jobId: string, bank: Bank, room: number) {
  const relevant = new Set((await getLatestFit(db, ownerId, jobId))?.fit.relevantItemIds ?? []);
  const items = bank.items.filter((i) => relevant.has(i.id));
  const about = [bank.profile?.headline, bank.profile?.summary]
    .filter((v): v is string => Boolean(v))
    .map((v) => v.replace(/\s+/g, " ").trim().slice(0, 600))
    .join("\n");
  const compact = compactProfile(
    { items: items.length > 0 ? items : bank.items, skills: bank.skills },
    Math.max(0, room - about.length),
  );
  return { ...compact, text: about ? `${about}\n${compact.text}` : compact.text };
}

/**
 * Draft "why this company" and "why this role" for a job (S20). One call at a time per job: a second
 * click gets `conflict`. Nothing is saved when the call fails or an answer claims a figure its
 * sources do not back. Answers the person edited are replaced only when they said so.
 */
export async function writeWhyAnswers(
  db: Db,
  ai: AiClient,
  ownerId: string,
  { jobId, replaceEdited }: { jobId: string; replaceEdited: boolean },
): Promise<Result<{ jobId: string }>> {
  const job = await getJob(db, ownerId, jobId);
  if (!job) return fail("not_found", "That job no longer exists.");
  const keepsEdit = (rows: ApplicationAnswerRow[]) =>
    !replaceEdited && rows.some((r) => r.source === "edited");
  if (keepsEdit(await jobRows(db, ownerId, jobId))) return fail("conflict", EDITED);
  const bank = await getBank(db, ownerId);
  if (bank.items.length === 0) {
    return fail("validation", "Add some experience or projects to your profile first.");
  }

  const jobBlock = buildJobBlock(job, []);
  const room =
    Math.floor(
      (GROQ_LIMITS.maxRequestTokens - AI_FEATURES.why_answers.maxOutputTokens - 100) *
        CHARS_PER_TOKEN,
    ) -
    SYSTEM_PROMPT.length -
    JSON.stringify(toGroqSchema(WhyAnswersResult)).length -
    buildWhyInput(jobBlock, job.rawText, "").length;
  const profile = await shownProfile(db, ownerId, jobId, bank, Math.max(0, room));

  let aiCallId: string | null = null;
  const generated = await ai.generate({
    feature: "why_answers",
    ownerId,
    targetId: jobId,
    promptVersion: PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    input: buildWhyInput(jobBlock, job.rawText, profile.text),
    schema: WhyAnswersResult,
    onCall: (id) => (aiCallId = id),
  });
  if (!generated.ok) return generated;

  const drafted: { key: WhyKey; text: string }[] = [];
  for (const [key, answer] of [
    ["why_company", generated.data.whyCompany],
    ["why_role", generated.data.whyRole],
  ] as const) {
    const cited = resolveCitations(profile.aliases, answer.sources);
    if (!cited.ok) {
      return fail("schema", "The AI referred to entries that do not exist. Try again.");
    }
    const ids = cited.data.map((t) => (t.kind === "item" ? t.itemId : t.bulletId));
    const text = answer.text.replace(/\s+/g, " ").trim();
    if (!text) return fail("schema", "The AI left an answer empty. Try again.");
    if (text.length > WHY_MAX_CHARS) {
      return fail("schema", "The AI wrote an answer that is too long. Try again.");
    }
    const { errors } = verifyWhy(text, bank, job, ids);
    if (errors.length > 0) {
      return fail(
        "schema",
        `The AI wrote something your profile does not back, so nothing was saved. ${errors.slice(0, 2).join(" ")} Try again.`,
      );
    }
    drafted.push({ key, text });
  }

  return db.transaction(async (tx) => {
    const rows = await jobRows(tx, ownerId, jobId).for("update");
    // An edit made while the AI was writing is kept too.
    if (keepsEdit(rows)) return fail("conflict", EDITED);
    if (rows.length > 0) {
      await tx.delete(applicationAnswers).where(
        inArray(
          applicationAnswers.id,
          rows.map((r) => r.id),
        ),
      );
    }
    await tx
      .insert(applicationAnswers)
      .values(drafted.map((d) => ({ ...d, ownerId, jobId, source: "ai" as const, aiCallId })));
    return ok({ jobId });
  });
}

/**
 * Save the person's own wording. `previous` is the text they started from, so a draft written
 * meanwhile is not silently overwritten.
 */
export async function saveWhyAnswer(
  db: Db,
  ownerId: string,
  { id, text, previous }: { id: string; text: string; previous: string },
): Promise<Result<{ warnings: string[] }>> {
  const owned = and(eq(applicationAnswers.id, id), eq(applicationAnswers.ownerId, ownerId));
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(applicationAnswers).where(owned).for("update");
    if (!row) return fail("not_found", GONE);
    if (row.text !== previous) {
      return fail("conflict", "This answer changed since you opened it. Reload the page.");
    }
    const job = await getJob(tx, ownerId, row.jobId);
    if (!job) return fail("not_found", GONE);
    const next = text.trim();
    const { errors, warnings } = verifyWhy(next, await getBank(tx, ownerId), job, null);
    if (errors.length > 0) return fail("validation", errors.slice(0, 2).join(" "));
    await tx
      .update(applicationAnswers)
      .set({ text: next, source: "edited", updatedAt: new Date() })
      .where(owned);
    return ok({ warnings });
  });
}
