import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { AiClient } from "@/lib/ai/types";
import { aiCalls, resumeImports } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import {
  buildImportInput,
  IMPORT_MAX_CHARS,
  IMPORT_MIN_CHARS,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from "./prompt";
import { ImportParse } from "./schema";

export type ImportRow = typeof resumeImports.$inferSelect;
export type ImportSource = ImportRow["source"];

export interface ParsedImport {
  importId: string;
  parsed: ImportParse;
}

/** Limits match the profile schemas, so applying an import can never fail on length. */
const MAX = {
  items: 30,
  bullets: 20,
  skills: 100,
  links: 10,
  name: 120,
  headline: 160,
  email: 160,
  phone: 40,
  location: 120,
  summary: 1200,
  title: 160,
  org: 160,
  bullet: 500,
  skill: 60,
  category: 40,
  linkLabel: 60,
  linkUrl: 300,
} as const;

/** Strip control characters, unify line breaks, drop trailing spaces and runs of blank lines. */
export function tidyText(raw: string): string {
  return (
    raw
      // eslint-disable-next-line no-control-regex -- removing control characters is the point
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

const text = (value: string | null, max: number): string | null => {
  const trimmed = value?.trim().slice(0, max).trim();
  return trimmed ? trimmed : null;
};

const month = (value: string | null): string | null => {
  const m = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(value?.trim() ?? "");
  return m ? `${m[1] ?? ""}-${m[2] ?? ""}` : null;
};

/** The model's output is untrusted: trim it, drop what is empty or unsafe, and cap every list. */
export function cleanParse(raw: ImportParse): ImportParse {
  const skillsByKey = new Map<string, { name: string; category: string | null }>();
  for (const s of raw.skills) {
    const name = text(s.name, MAX.skill)?.replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLowerCase();
    const category = text(s.category, MAX.category);
    const seen = skillsByKey.get(key);
    if (!seen) skillsByKey.set(key, { name, category });
    else if (seen.category === null && category !== null) seen.category = category;
  }

  return {
    header: {
      fullName: text(raw.header.fullName, MAX.name) ?? "",
      headline: text(raw.header.headline, MAX.headline),
      email: text(raw.header.email, MAX.email),
      phone: text(raw.header.phone, MAX.phone),
      location: text(raw.header.location, MAX.location),
      links: raw.header.links
        .map((l) => ({ label: text(l.label, MAX.linkLabel), url: text(l.url, MAX.linkUrl) }))
        .filter(
          (l): l is { label: string; url: string } =>
            l.label !== null && l.url !== null && /^https?:\/\/\S+$/i.test(l.url),
        )
        .slice(0, MAX.links),
    },
    summary: text(raw.summary, MAX.summary),
    items: raw.items
      .map((item) => {
        const startDate = month(item.startDate);
        return {
          kind: item.kind,
          title: text(item.title, MAX.title),
          org: text(item.org, MAX.org),
          location: text(item.location, MAX.location),
          startDate,
          endDate: item.isCurrent ? null : month(item.endDate),
          isCurrent: item.isCurrent,
          bullets: item.bullets
            .map((b) => text(b, MAX.bullet))
            .filter((b): b is string => b !== null)
            .slice(0, MAX.bullets),
        };
      })
      .filter((item): item is typeof item & { title: string } => item.title !== null)
      .slice(0, MAX.items),
    skills: [...skillsByKey.values()].slice(0, MAX.skills),
  };
}

/** The import waiting for review, if any. Owner-scoped. */
export async function getActiveImport(db: Db, ownerId: string): Promise<ImportRow | null> {
  const [row] = await db
    .select()
    .from(resumeImports)
    .where(and(eq(resumeImports.ownerId, ownerId), eq(resumeImports.status, "parsed")))
    .orderBy(desc(resumeImports.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * Parse resume text into a reviewable import (spec §6.1). The text limits are checked here, before
 * any provider call. The AI call goes through the injected client (so the quota guard applies); its
 * target is the owner, so a second click while one import runs is a `conflict`, not a second call.
 * On success a previous unreviewed import is discarded (raw text and parse cleared, D6).
 */
export async function parseResume(
  db: Db,
  ai: AiClient,
  ownerId: string,
  input: { source: ImportSource; text: string },
): Promise<Result<ParsedImport>> {
  const resume = tidyText(input.text);
  if (resume.length < IMPORT_MIN_CHARS) {
    return fail(
      "validation",
      input.source === "pdf"
        ? "No text could be read from this PDF. If it is a scan, paste the text instead."
        : `That is too short to be a resume. Paste at least ${String(IMPORT_MIN_CHARS)} characters.`,
    );
  }
  if (resume.length > IMPORT_MAX_CHARS) {
    return fail(
      "validation",
      `This resume is ${resume.length.toLocaleString("en-US")} characters; the limit is ${IMPORT_MAX_CHARS.toLocaleString("en-US")}. Remove older roles or paste it in parts.`,
    );
  }

  const generated = await ai.generate({
    feature: "import",
    ownerId,
    targetId: ownerId,
    promptVersion: PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    input: buildImportInput(resume),
    schema: ImportParse,
  });
  if (!generated.ok) return generated;

  const parsed = cleanParse(generated.data);
  if (parsed.header.fullName === "") {
    return fail(
      "schema",
      "The AI could not find a name in this resume. Check the text and try again.",
    );
  }

  const importId = randomUUID();
  await db.transaction(async (tx) => {
    const [call] = await tx
      .select({ id: aiCalls.id })
      .from(aiCalls)
      .where(
        and(
          eq(aiCalls.ownerId, ownerId),
          eq(aiCalls.feature, "import"),
          eq(aiCalls.targetId, ownerId),
        ),
      )
      .orderBy(desc(aiCalls.createdAt))
      .limit(1);

    await tx
      .update(resumeImports)
      .set({ status: "discarded", rawText: null, parsed: null, resolvedAt: new Date() })
      .where(and(eq(resumeImports.ownerId, ownerId), eq(resumeImports.status, "parsed")));

    await tx.insert(resumeImports).values({
      id: importId,
      ownerId,
      source: input.source,
      rawText: resume,
      status: "parsed",
      parsed,
      aiCallId: call?.id ?? null,
    });
  });
  return ok({ importId, parsed });
}
