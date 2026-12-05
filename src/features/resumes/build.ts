import { newestFirst } from "@/features/fit/compact";
import type { Bank, ProfileItemRow } from "@/features/profile/service";
import { buildAliases, type Aliases } from "@/lib/ai/aliases";
import { fail, ok, type Result } from "@/lib/result";
import {
  BULLET_MAX_CHARS,
  SECTION_KINDS,
  SKILLS_MAX,
  SUMMARY_MAX_CHARS,
  type ResumeDoc,
  type ResumeItem,
  type TailorResult,
} from "./schema";

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * The profile as the tailor call sees it: the most relevant entries first (as the fit check rated
 * them, then newest), with full bullets because the model rewrites them. Over budget, bullets are
 * dropped from the least relevant entries first.
 */
export function tailorProfile(
  bank: Bank,
  relevantItemIds: string[],
  maxChars: number,
): { text: string; aliases: Aliases } {
  const rank = new Map(relevantItemIds.map((id, i) => [id, i]));
  const last = relevantItemIds.length;
  const items = [...bank.items]
    .sort((a, b) => (rank.get(a.id) ?? last) - (rank.get(b.id) ?? last) || newestFirst(a, b))
    .map((item) => ({
      id: item.id,
      head: [item.kind, oneLine(item.title), item.org && oneLine(item.org)]
        .filter(Boolean)
        .join(" | "),
      bullets: item.bullets.map((b) => ({ id: b.id, text: oneLine(b.text) })),
    }));
  const skills = bank.skills.map((s) => oneLine(s.name));
  const about = [bank.profile?.headline, bank.profile?.summary]
    .filter((v): v is string => Boolean(v))
    .map(oneLine);

  const render = () =>
    [
      ...about.map((line) => `About: ${line}`),
      `Skills: ${skills.join(", ") || "none listed"}`,
      ...items.flatMap((item, i) => [
        `i${String(i + 1)}: ${item.head}`,
        ...item.bullets.map((b, j) => `  i${String(i + 1)}.b${String(j + 1)}: ${b.text}`),
      ]),
    ].join("\n");

  let text = render();
  while (text.length > maxChars) {
    const withBullets = items.findLast((item) => item.bullets.length > 0);
    if (withBullets) withBullets.bullets.pop();
    else if (items.length > 1) items.pop();
    else if (skills.length > 0) skills.pop();
    else if (about.length > 0) about.pop();
    else break;
    text = render();
  }
  return { text, aliases: buildAliases(items) };
}

const snapshot = (item: ProfileItemRow, bullets: ResumeItem["bullets"]): ResumeItem => ({
  sourceItemId: item.id,
  title: item.title,
  org: item.org,
  location: item.location,
  startDate: item.startDate,
  endDate: item.endDate,
  isCurrent: item.isCurrent,
  bullets,
});

/**
 * Take names, titles, employers, dates and skill spellings from the bank again, so a corrected
 * profile reaches a draft when it is saved or cloned. Wording and sources stay.
 */
export function resnapshot(doc: ResumeDoc, bank: Bank): ResumeDoc {
  const byId = new Map(bank.items.map((i) => [i.id, i]));
  const spelling = new Map(bank.skills.map((s) => [s.name.trim().toLowerCase(), s.name]));
  const p = bank.profile;
  return {
    header: p
      ? {
          fullName: p.fullName,
          headline: p.headline,
          email: p.email,
          phone: p.phone,
          location: p.location,
          links: p.links,
        }
      : doc.header,
    summary: doc.summary,
    sections: doc.sections.map((section) => ({
      kind: section.kind,
      items: section.items.map((item) => {
        const source = byId.get(item.sourceItemId);
        return source ? snapshot(source, item.bullets) : item;
      }),
    })),
    skills: doc.skills.map((s) => spelling.get(s.toLowerCase()) ?? s),
  };
}

const UNKNOWN = "The AI referred to profile entries that do not exist. Try again.";

/**
 * Turn the model's answer into a `ResumeDoc`: its wording, with every title, employer and date
 * copied from the bank. Education and certifications are facts, so all of them are included. An
 * alias that was never shown refuses the whole answer.
 */
export function buildDoc(answer: TailorResult, aliases: Aliases, bank: Bank): Result<ResumeDoc> {
  if (!bank.profile) return fail("validation", "Add your name to your profile first.");
  const byId = new Map(bank.items.map((i) => [i.id, i]));
  const chosen = new Map<string, ResumeItem["bullets"]>();

  for (const entry of answer.items) {
    const target = aliases.resolve(entry.item);
    if (target?.kind !== "item") return fail("schema", UNKNOWN);
    const bullets = chosen.get(target.itemId) ?? [];
    for (const bullet of entry.bullets) {
      const sources: string[] = [];
      for (const alias of bullet.sources) {
        const source = aliases.resolve(alias);
        if (!source) return fail("schema", UNKNOWN);
        // Citing the entry itself adds nothing; citing another entry is refused.
        if (source.kind === "item") {
          if (source.itemId !== target.itemId) return fail("schema", UNKNOWN);
        } else {
          // A bullet of another entry stays in the list, so the verifier refuses it.
          sources.push(source.bulletId);
        }
      }
      const text = oneLine(bullet.text).slice(0, BULLET_MAX_CHARS);
      if (text) bullets.push({ text, sourceBulletIds: [...new Set(sources)] });
    }
    chosen.set(target.itemId, bullets);
  }

  for (const item of bank.items) {
    if ((item.kind === "education" || item.kind === "certification") && !chosen.has(item.id)) {
      chosen.set(
        item.id,
        item.bullets.map((b) => ({ text: b.text, sourceBulletIds: [b.id] })),
      );
    }
  }

  const sections: ResumeDoc["sections"] = [];
  for (const kind of SECTION_KINDS) {
    const items = [...chosen]
      .flatMap(([id, bullets]) => {
        const item = byId.get(id);
        return item?.kind === kind ? [{ item, bullets }] : [];
      })
      // A resume lists the newest first, whatever order the model chose.
      .sort((a, b) => newestFirst(a.item, b.item))
      .map(({ item, bullets }) => snapshot(item, bullets));
    if (items.length > 0) sections.push({ kind, items });
  }

  const spelling = new Map(bank.skills.map((s) => [s.name.trim().toLowerCase(), s.name]));
  const skills = new Map<string, string>();
  for (const name of answer.skills) {
    const key = name.trim().toLowerCase();
    // An unknown skill is kept as written, for the verifier to refuse.
    if (key) skills.set(key, spelling.get(key) ?? name.trim());
  }

  const { fullName, headline, email, phone, location, links } = bank.profile;
  return ok({
    header: { fullName, headline, email, phone, location, links },
    summary: oneLine(answer.summary).slice(0, SUMMARY_MAX_CHARS),
    sections,
    skills: [...skills.values()].slice(0, SKILLS_MAX),
  });
}
