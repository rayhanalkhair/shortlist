import { period, SECTION_TITLES } from "./format";
import type { ResumeDoc, ResumeItem } from "./schema";

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

export interface OutlineItem {
  alias: string;
  item: ResumeItem;
  /** The bullets that fitted, in order; `i2.b1` is `bullets[0]` of the entry `i2`. */
  bullets: ResumeItem["bullets"];
}

/**
 * A saved resume as an AI call reads it, with an id per entry and bullet and without contact
 * details. Over the budget, bullets are dropped from the end (the oldest entries); nothing else is.
 */
export function resumeOutline(
  doc: ResumeDoc,
  maxChars: number,
): { text: string; items: OutlineItem[] } {
  const items: OutlineItem[] = doc.sections
    .flatMap((section) => section.items)
    .map((item, i) => ({ alias: `i${String(i + 1)}`, item, bullets: [...item.bullets] }));
  const entry = new Map(items.map((e) => [e.item.sourceItemId, e]));

  const render = () =>
    [
      ...(doc.header.headline ? [`Headline: ${oneLine(doc.header.headline)}`] : []),
      ...(doc.summary ? [`Summary: ${oneLine(doc.summary)}`] : []),
      ...doc.sections.flatMap((section) => [
        `${SECTION_TITLES[section.kind]}:`,
        ...section.items.flatMap((item) => {
          const e = entry.get(item.sourceItemId);
          if (!e) return [];
          const head = [item.title, item.org, period(item)]
            .filter((v): v is string => Boolean(v))
            .map(oneLine)
            .join(" | ");
          return [
            `${e.alias}: ${head}`,
            ...e.bullets.map((b, j) => `  ${e.alias}.b${String(j + 1)}: ${oneLine(b.text)}`),
          ];
        }),
      ]),
      `Skills: ${doc.skills.map(oneLine).join(", ") || "none listed"}`,
    ].join("\n");

  let text = render();
  while (text.length > maxChars) {
    const withBullets = items.findLast((e) => e.bullets.length > 0);
    if (!withBullets) break;
    withBullets.bullets.pop();
    text = render();
  }
  return { text, items };
}
