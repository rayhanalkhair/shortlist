import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { jobs } from "./jobs";
import { interviewQuestionSets } from "./prep";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const mockMode = pgEnum("mock_mode", ["text", "voice"]);
export const mockStatus = pgEnum("mock_status", ["active", "finished", "abandoned"]);
export const mockTurnStatus = pgEnum("mock_turn_status", ["pending", "answered"]);

export type Readiness = "low" | "medium" | "high";

export interface MockSummary {
  overall: string;
  top3Fixes: string[];
  readiness: Readiness;
}

export interface TurnFeedback {
  /** 1 to 5. */
  structure: number;
  specificity: number;
  length: "short" | "ok" | "long";
  strengths: string[];
  fixes: string[];
  suggestedStoryId: string | null;
  rewriteHint: string;
  /** The next question, when this answer earned a follow-up. */
  followUp: string | null;
}

export const mockSessions = pgTable(
  "mock_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "restrict" }),
    /** The script: fixed for the whole session (spec §12). */
    questionSetId: uuid("question_set_id")
      .notNull()
      .references(() => interviewQuestionSets.id, { onDelete: "restrict" }),
    mode: mockMode("mode").notNull().default("text"),
    status: mockStatus("status").notNull().default("active"),
    summary: jsonb("summary").$type<MockSummary>(),
    createdAt: ts("created_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    /** Set while one request is writing the summary, so two Finish clicks make one AI call. */
    finishingAt: ts("finishing_at"),
  },
  (t) => [
    uniqueIndex("mock_sessions_one_active")
      .on(t.ownerId, t.jobId)
      .where(sql`${t.status} = 'active'`),
    index("mock_sessions_job_created_idx").on(t.ownerId, t.jobId, t.createdAt),
  ],
);

/** A row is the claim on one answer: `pending` while the AI reads it, then `answered`. */
export const mockTurns = pgTable(
  "mock_turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => mockSessions.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    question: text("question").notNull(),
    isFollowUp: boolean("is_follow_up").notNull(),
    status: mockTurnStatus("status").notNull().default("pending"),
    answer: text("answer"),
    feedback: jsonb("feedback").$type<TurnFeedback>(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [unique("mock_turns_session_seq_unique").on(t.sessionId, t.seq)],
);
