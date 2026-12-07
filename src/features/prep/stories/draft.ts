import { createHash } from "node:crypto";
import { AI_FEATURES, GROQ_LIMITS } from "@/config/ai";
import { hashTarget } from "@/features/jobs/clean";
import { getBank } from "@/features/profile/service";
import { resolveCitations } from "@/lib/ai/aliases";
import { CHARS_PER_TOKEN } from "@/lib/ai/estimate";
import { toGroqSchema } from "@/lib/ai/json-schema";
import type { AiClient } from "@/lib/ai/types";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { STORY_PARTS, verifyStory } from "@/lib/verify/story";
import { buildDraftInput, PROMPT_VERSION, renderEntries, SYSTEM_PROMPT } from "./prompt";
import { DraftInput, PART_MAX_CHARS, StarDraftResult, TITLE_MAX_CHARS } from "./schema";
import { createStory } from "./service";

const oneLine = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);

/** Characters left for the entries once everything else in the request is counted. */
function entryBudget(note: string): number {
  const room = GROQ_LIMITS.maxRequestTokens - AI_FEATURES.star_draft.maxOutputTokens - 100;
  const fixed =
    SYSTEM_PROMPT.length +
    JSON.stringify(toGroqSchema(StarDraftResult)).length +
    buildDraftInput("", note).length;
  return Math.max(0, Math.floor(room * CHARS_PER_TOKEN) - fixed);
}

/**
 * Draft a story from the chosen bank items. Nothing is saved when the call fails or the answer has
 * a number those items cannot back. The call's target is the choice, so a double click is one call.
 */
export async function draftStory(
  db: Db,
  ai: AiClient,
  ownerId: string,
  input: DraftInput,
): Promise<Result<{ id: string }>> {
  const parsed = DraftInput.safeParse(input);
  if (!parsed.success) {
    return fail("validation", parsed.error.issues[0]?.message ?? "Invalid input.");
  }
  const { itemIds, note } = parsed.data;
  const bank = await getBank(db, ownerId);
  const chosen = bank.items.filter((item) => itemIds.includes(item.id));
  if (chosen.length !== itemIds.length) {
    return fail("validation", "One of those entries is no longer in your profile.");
  }

  const entries = renderEntries(chosen, entryBudget(note));
  const key = createHash("sha256")
    .update(JSON.stringify([[...itemIds].sort(), note]))
    .digest("hex");
  const generated = await ai.generate({
    feature: "star_draft",
    ownerId,
    targetId: hashTarget(key),
    promptVersion: PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    input: buildDraftInput(entries.text, note),
    schema: StarDraftResult,
  });
  if (!generated.ok) return generated;
  const answer = generated.data;

  if (!resolveCitations(entries.aliases, answer.sources).ok) {
    return fail("schema", "The AI referred to profile entries that do not exist. Try again.");
  }
  const story = {
    title: oneLine(answer.title, TITLE_MAX_CHARS),
    situation: oneLine(answer.situation, PART_MAX_CHARS),
    task: oneLine(answer.task, PART_MAX_CHARS),
    action: oneLine(answer.action, PART_MAX_CHARS),
    result: oneLine(answer.result, PART_MAX_CHARS),
    tags: [],
  };
  if (!story.title || !STORY_PARTS.some((part) => story[part])) {
    return fail("schema", "The AI left the story empty. Try again.");
  }
  const { errors } = verifyStory(story, itemIds, bank);
  if (errors.length > 0) {
    return fail(
      "schema",
      `The AI wrote something your profile does not back, so nothing was saved. ${errors.slice(0, 3).join(" ")} Try again.`,
    );
  }
  const saved = await createStory(db, ownerId, { ...story, itemIds });
  return saved.ok ? ok(saved.data) : saved;
}
