import { bankVocabulary, type VerifyBank } from "./bank";
import { createCheck, vocabularyOf, type Verdict } from "./text";

/** What the check reads of a STAR story. */
export interface VerifyStory {
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  tags: string[];
}

export const STORY_PARTS = ["situation", "task", "action", "result"] as const;

const OPENERS = new Set(
  (
    "when then so because first next later finally over most both each there here one it if " +
    "although however therefore also instead since within without until every nobody everyone " +
    "people users teammates colleagues customers"
  ).split(" "),
);

const NAMES = {
  title: "The title",
  situation: "The situation",
  task: "The task",
  action: "The action",
  result: "The result",
} as const;

/**
 * The fabrication check for STAR stories (D5, spec §12): a figure or duration must be in one of the
 * linked bank items, and a name or claim the bank lacks is a warning. The profile summary and the
 * person's own note back nothing. A story saved from a mock answer is also backed by that answer.
 */
export function verifyStory(
  story: VerifyStory,
  itemIds: string[],
  bank: VerifyBank,
  answer: string | null = null,
): Verdict {
  const check = createCheck(
    new Set([...bankVocabulary(bank), ...vocabularyOf(answer ? [answer] : [])]),
  );
  const entries = new Map(bank.items.map((i) => [i.id, i]));

  const sources: string[] = answer ? [answer] : [];
  const years: string[] = [];
  for (const id of itemIds) {
    const item = entries.get(id);
    if (!item) {
      check.error("This story points at something no longer in your profile.");
      continue;
    }
    sources.push(item.title, item.org ?? "", item.location ?? "");
    sources.push(...item.bullets.map((b) => b.text));
    years.push(...[item.startDate, item.endDate].flatMap((d) => (d ? [d.slice(0, 4)] : [])));
  }

  for (const part of ["title", ...STORY_PARTS] as const) {
    check.numbers(story[part], sources, years, NAMES[part]);
    check.warn(story[part], OPENERS);
  }
  const tags = story.tags.join(", ");
  check.numbers(tags, sources, years, "A tag");
  check.warn(tags);
  return check.verdict();
}
