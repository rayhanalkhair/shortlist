import { sql } from "drizzle-orm";
import {
  char,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { aiCalls } from "./ai-calls";
import { user } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const workMode = pgEnum("work_mode", ["remote", "hybrid", "onsite", "unknown"]);
export const salaryPeriod = pgEnum("salary_period", ["year", "month", "hour"]);
export const jobLanguage = pgEnum("job_language", ["en", "id", "other"]);
export const jobQuality = pgEnum("job_quality", ["ok", "caution", "avoid"]);
export const jobStatus = pgEnum("job_status", [
  "saved",
  "applying",
  "applied",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
]);
export const fitVerdict = pgEnum("fit_verdict", ["strong", "possible", "stretch", "skip"]);
export const importSource = pgEnum("import_source", ["pdf", "text"]);
export const importStatus = pgEnum("import_status", ["parsed", "applied", "discarded", "failed"]);

export interface JobRequirement {
  text: string;
  skill: string | null;
}
export interface RedFlag {
  code: string;
  severity: "low" | "medium" | "high";
  evidence: string;
}
export interface FitRequirement {
  text: string;
  kind: "must" | "nice";
  status: "met" | "partial" | "missing";
  evidence: string[];
  note: string | null;
}

/** No delete in phase 1: jobs are withdrawn, not removed. */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    sourceUrl: text("source_url"),
    rawText: text("raw_text").notNull(),
    /** sha256 of the whitespace-normalised raw text. */
    contentHash: text("content_hash").notNull(),
    title: text("title").notNull(),
    company: text("company"),
    location: text("location"),
    workMode: workMode("work_mode").notNull().default("unknown"),
    employmentType: text("employment_type"),
    seniority: text("seniority"),
    salaryMin: numeric("salary_min", { mode: "number" }),
    salaryMax: numeric("salary_max", { mode: "number" }),
    /** ISO 4217, validated in code; invalid becomes null. */
    salaryCurrency: char("salary_currency", { length: 3 }),
    salaryPeriod: salaryPeriod("salary_period"),
    language: jobLanguage("language").notNull().default("en"),
    mustHaves: jsonb("must_haves").$type<JobRequirement[]>().notNull().default([]),
    niceToHaves: jsonb("nice_to_haves").$type<JobRequirement[]>().notNull().default([]),
    responsibilities: jsonb("responsibilities").$type<string[]>().notNull().default([]),
    redFlags: jsonb("red_flags").$type<RedFlag[]>().notNull().default([]),
    quality: jobQuality("quality").notNull().default("ok"),
    status: jobStatus("status").notNull().default("saved"),
    appliedAt: ts("applied_at"),
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("jobs_owner_content_hash_unique").on(t.ownerId, t.contentHash),
    index("jobs_owner_status_updated_idx").on(t.ownerId, t.status, t.updatedAt.desc()),
  ],
);

export const fitAssessments = pgTable(
  "fit_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "restrict" }),
    score: integer("score").notNull(),
    verdict: fitVerdict("verdict").notNull(),
    requirements: jsonb("requirements").$type<FitRequirement[]>().notNull(),
    relevantItemIds: uuid("relevant_item_ids").array().notNull(),
    summary: text("summary").notNull(),
    /** Hash of the bank at assessment time; a different hash marks the assessment stale. */
    profileHash: text("profile_hash").notNull(),
    aiCallId: uuid("ai_call_id").references(() => aiCalls.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("fit_assessments_score_check", sql`${t.score} between 0 and 100`),
    index("fit_assessments_job_created_idx").on(t.jobId, t.createdAt.desc()),
  ],
);

export const resumeImports = pgTable(
  "resume_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    source: importSource("source").notNull(),
    /** Nulled on apply or discard (D6). */
    rawText: text("raw_text"),
    status: importStatus("status").notNull().default("parsed"),
    /** Nulled on apply or discard. */
    parsed: jsonb("parsed"),
    aiCallId: uuid("ai_call_id").references(() => aiCalls.id),
    createdAt: ts("created_at").notNull().defaultNow(),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [index("resume_imports_owner_created_idx").on(t.ownerId, t.createdAt)],
);
