import { createHash } from "node:crypto";
import type { Bank, ProfileItemRow } from "@/features/profile/service";
import { buildAliases, type Aliases } from "@/lib/ai/aliases";

/**
 * The profile bank as the model sees it (spec §6.3): skills, then each item with a short alias,
 * its kind, title, organisation, years and up to three bullets cut to 160 characters. Newest items
 * come first, so what is trimmed to fit the budget is the oldest.
 */
export const BULLETS_PER_ITEM = 3;
export const BULLET_CHARS = 160;

export interface CompactProfile {
  text: string;
  /** Resolves only the aliases that appear in `text`. */
  aliases: Aliases;
  /** The skill names that appear in `text`; the model may cite them by name. */
  skills: string[];
}

const clip = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);

/** Current first, then the latest end (or start) date; undated last. */
export function newestFirst(a: ProfileItemRow, b: ProfileItemRow): number {
  const key = (i: ProfileItemRow) => (i.isCurrent ? "9999" : (i.endDate ?? i.startDate ?? ""));
  return (
    key(b).localeCompare(key(a)) ||
    (b.startDate ?? "").localeCompare(a.startDate ?? "") ||
    a.sortOrder - b.sortOrder ||
    a.id.localeCompare(b.id)
  );
}

function years(item: ProfileItemRow): string {
  const start = item.startDate?.slice(0, 4);
  const end = item.isCurrent ? "now" : item.endDate?.slice(0, 4);
  return [start, end].filter(Boolean).join("-");
}

export function compactProfile(
  bank: Pick<Bank, "items" | "skills">,
  maxChars: number,
): CompactProfile {
  const items = [...bank.items].sort(newestFirst).map((item) => ({
    id: item.id,
    head: [item.kind, clip(item.title, 100), item.org && clip(item.org, 80), years(item)]
      .filter(Boolean)
      .join(" | "),
    bullets: item.bullets
      .slice(0, BULLETS_PER_ITEM)
      .map((b) => ({ id: b.id, text: clip(b.text, BULLET_CHARS) })),
  }));
  const skills = bank.skills.map((s) => clip(s.name, 60));

  const render = () =>
    [
      `Skills: ${skills.join(", ") || "none listed"}`,
      ...items.flatMap((item, i) => [
        `i${String(i + 1)}: ${item.head}`,
        ...item.bullets.map((b, j) => `  i${String(i + 1)}.b${String(j + 1)}: ${b.text}`),
      ]),
    ].join("\n");

  let text = render();
  while (text.length > maxChars) {
    // Bullets from the oldest items first, then whole old items, then skills.
    const withBullets = items.findLast((item) => item.bullets.length > 0);
    if (withBullets) withBullets.bullets.pop();
    else if (items.length > 1) items.pop();
    else if (skills.length > 0) skills.pop();
    else if (items.length > 0) items.pop();
    else break;
    text = render();
  }
  return { text, aliases: buildAliases(items), skills };
}

/** A hash of what a fit check reads. Order on screen does not matter; any change in content does. */
export function profileHash(bank: Pick<Bank, "items" | "skills">): string {
  const items = [...bank.items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((i) => [
      i.id,
      i.kind,
      i.title,
      i.org,
      i.location,
      i.startDate,
      i.endDate,
      i.isCurrent,
      i.bullets.map((b) => [b.id, b.text]),
      i.tags,
    ]);
  const skills = bank.skills.map((s) => s.name.toLowerCase()).sort();
  return createHash("sha256").update(JSON.stringify({ items, skills })).digest("hex");
}
