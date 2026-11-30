import {
  type AnyPgColumn,
  char,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { aiCalls } from "./ai-calls";
import { user } from "./auth";
import { jobs } from "./jobs";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const versionStatus = pgEnum("version_status", ["draft", "frozen"]);

/**
 * A frozen row is immutable: a hand-written trigger (see the custom migration) blocks UPDATE and
 * DELETE once `status = 'frozen'`. Restrict FKs mean nothing cascades into a frozen row.
 */
export const resumeVersions = pgTable(
  "resume_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "restrict" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => resumeVersions.id, {
      onDelete: "restrict",
    }),
    version: integer("version").notNull(),
    locale: char("locale", { length: 2 }).notNull().default("en"),
    template: text("template").notNull().default("ats-en"),
    /** `ResumeDoc` (spec §5), built in code from AI text plus a snapshot of bank fields. */
    content: jsonb("content").notNull(),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    status: versionStatus("status").notNull().default("draft"),
    frozenAt: ts("frozen_at"),
    idempotencyKey: uuid("idempotency_key"),
    aiCallId: uuid("ai_call_id").references(() => aiCalls.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("resume_versions_owner_job_version_unique")
      .on(t.ownerId, t.jobId, t.version)
      .nullsNotDistinct(),
    unique("resume_versions_idempotency_key_unique").on(t.idempotencyKey),
  ],
);
