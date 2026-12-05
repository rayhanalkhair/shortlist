import { integer, jsonb, pgTable, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { aiCalls } from "./ai-calls";
import { user } from "./auth";
import { jobs } from "./jobs";
import { resumeVersions, versionStatus } from "./resumes";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * Frozen rows are immutable, by the same hand-written trigger pattern as `resume_versions`. Restrict
 * FKs mean nothing cascades into a frozen row.
 */
export const coverLetters = pgTable(
  "cover_letters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "restrict" }),
    /** The frozen resume the letter was written from. */
    resumeVersionId: uuid("resume_version_id").references(() => resumeVersions.id, {
      onDelete: "restrict",
    }),
    version: integer("version").notNull(),
    /** `CoverLetterDoc`: the AI's wording with source ids, and a copy of the header. */
    content: jsonb("content").notNull(),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    status: versionStatus("status").notNull().default("draft"),
    frozenAt: ts("frozen_at"),
    idempotencyKey: uuid("idempotency_key"),
    aiCallId: uuid("ai_call_id").references(() => aiCalls.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("cover_letters_owner_job_version_unique")
      .on(t.ownerId, t.jobId, t.version)
      .nullsNotDistinct(),
    unique("cover_letters_idempotency_key_unique").on(t.idempotencyKey),
  ],
);
