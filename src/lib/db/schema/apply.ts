import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { aiCalls } from "./ai-calls";
import { user } from "./auth";
import { jobs } from "./jobs";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const answerKey = pgEnum("answer_key", [
  "salary_expectation",
  "notice_period",
  "work_authorization",
  "availability",
  "links",
  "custom",
]);

/** Reusable answers for application forms (S19). The person's own words. */
export const answerBank = pgTable(
  "answer_bank",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    key: answerKey("key").notNull(),
    label: text("label").notNull(),
    text: text("text").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("answer_bank_owner_order_idx").on(t.ownerId, t.sortOrder),
    // One answer per fixed kind; any number of custom ones.
    uniqueIndex("answer_bank_owner_key_unique")
      .on(t.ownerId, t.key)
      .where(sql`${t.key} <> 'custom'`),
  ],
);

export const applicationAnswerKey = pgEnum("application_answer_key", [
  "why_company",
  "why_role",
  "custom",
]);
export const applicationAnswerSource = pgEnum("application_answer_source", ["ai", "edited"]);

/** Answers written for one job (S20). */
export const applicationAnswers = pgTable(
  "application_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "restrict" }),
    key: applicationAnswerKey("key").notNull(),
    text: text("text").notNull(),
    source: applicationAnswerSource("source").notNull(),
    aiCallId: uuid("ai_call_id").references(() => aiCalls.id),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("application_answers_job_key_unique")
      .on(t.ownerId, t.jobId, t.key)
      .where(sql`${t.key} <> 'custom'`),
  ],
);
