import { createHash } from "node:crypto";
import type { JobRequirement, RedFlag } from "@/lib/db/schema/jobs";
import type { JobParse } from "./schema";

/** Pure rules applied to a job post and to what the model said about it. */

const normaliseSpace = (value: string) => value.replace(/\s+/g, " ").trim();

/** sha256 of the whitespace-normalised raw text (spec §4). */
export function contentHash(raw: string): string {
  return createHash("sha256").update(normaliseSpace(raw)).digest("hex");
}

/** A uuid-shaped id from the hash, used as the AI call's claim target for this post. */
export function hashTarget(hash: string): string {
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

const forMatch = (value: string) =>
  normaliseSpace(value.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')).toLowerCase();

const EVIDENCE_MIN_CHARS = 4;

/** Only flags that quote the post survive (spec §5.1). */
export function keepQuotedFlags(flags: JobParse["redFlags"], post: string): RedFlag[] {
  const haystack = forMatch(post);
  return flags
    .map((flag) => ({
      code: flag.code,
      // Asking a candidate to pay before hiring is a scam signal whatever the model said.
      severity: flag.code === "upfront_fee" ? ("high" as const) : flag.severity,
      evidence: normaliseSpace(flag.evidence.replace(/^["'“”\s]+|["'“”\s]+$/g, "")),
    }))
    .filter((flag) => {
      const needle = forMatch(flag.evidence);
      return needle.length >= EVIDENCE_MIN_CHARS && haystack.includes(needle);
    })
    .slice(0, 12)
    .map((flag) => ({ ...flag, evidence: flag.evidence.slice(0, 300) }));
}

export function deriveQuality(flags: RedFlag[]): "ok" | "caution" | "avoid" {
  if (flags.some((f) => f.severity === "high")) return "avoid";
  if (flags.some((f) => f.severity === "medium")) return "caution";
  return "ok";
}

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

export function isoCurrency(value: string | null): string | null {
  const code = value?.trim().toUpperCase() ?? "";
  return CURRENCIES.has(code) ? code : null;
}

const text = (value: string | null, max: number): string | null => {
  const trimmed = value ? normaliseSpace(value).slice(0, max).trim() : "";
  return trimmed || null;
};

const amount = (value: number | null) =>
  value !== null && Number.isFinite(value) && value > 0 && value < 1e15 ? value : null;

const requirements = (list: JobParse["mustHaves"]): JobRequirement[] =>
  list
    .flatMap((r) => {
      const t = text(r.text, 300);
      return t ? [{ text: t, skill: text(r.skill, 60) }] : [];
    })
    .slice(0, 25);

/** The model's output is untrusted: trim, cap, drop what is empty or cannot be backed by the post. */
export function cleanJob(raw: JobParse, post: string) {
  let min = amount(raw.salary.min);
  let max = amount(raw.salary.max);
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  const redFlags = keepQuotedFlags(raw.redFlags, post);
  return {
    title: text(raw.title, 160),
    company: text(raw.company, 160),
    location: text(raw.location, 120),
    workMode: raw.workMode,
    employmentType: text(raw.employmentType, 60),
    seniority: text(raw.seniority, 60),
    salaryMin: min,
    salaryMax: max,
    salaryCurrency: isoCurrency(raw.salary.currency),
    salaryPeriod: raw.salary.period,
    language: raw.language,
    mustHaves: requirements(raw.mustHaves),
    niceToHaves: requirements(raw.niceToHaves),
    responsibilities: raw.responsibilities.flatMap((r) => text(r, 300) ?? []).slice(0, 25),
    redFlags,
    quality: deriveQuality(redFlags),
  };
}
