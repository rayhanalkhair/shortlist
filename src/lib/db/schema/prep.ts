import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { aiCalls } from "./ai-calls";
import { user } from "./auth";
import { jobs } from "./jobs";
import { profileItems } from "./profile";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const storyStatus = pgEnum("story_status", ["draft", "approved"]);

/** What an approval covered. When the bank no longer matches it, the story needs a new one. */
export interface StoryApproval {
  itemIds: string[];
  /** The warnings the person confirmed. */
  confirmed: string[];
}

export const starStories = pgTable(
  "star_stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    title: text("title").notNull(),
    situation: text("situation").notNull(),
    task: text("task").notNull(),
    action: text("action").notNull(),
    result: text("result").notNull(),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    status: storyStatus("status").notNull().default("draft"),
    approval: jsonb("approval").$type<StoryApproval>(),
    /**
     * The mock answer this story was saved from, copied so it keeps backing the story (spec §12).
     * Set by the server from the stored turn, never from what a client sends.
     */
    answerSource: text("answer_source"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("star_stories_owner_status_idx").on(t.ownerId, t.status)],
);

/** The bank items a story draws on. Deleting either end removes the link (spec §12). */
export const starStoryItems = pgTable(
  "star_story_items",
  {
    storyId: uuid("story_id")
      .notNull()
      .references(() => starStories.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => profileItems.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.itemId] })],
);

export type QuestionKind = "behavioral" | "technical" | "role" | "company";

export interface InterviewQuestion {
  text: string;
  kind: QuestionKind;
  why: string;
  storyIds: string[];
  /** The fit gap this question is for, in the job's words, or null. */
  gap: string | null;
}

/** The latest set per job wins. `questions` holds `{ pending: true }` while the AI writes it. */
export const interviewQuestionSets = pgTable(
  "interview_question_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "restrict" }),
    questions: jsonb("questions").$type<InterviewQuestion[]>().notNull(),
    idempotencyKey: uuid("idempotency_key").notNull(),
    aiCallId: uuid("ai_call_id").references(() => aiCalls.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("interview_question_sets_idempotency_key_unique").on(t.idempotencyKey),
    index("interview_question_sets_job_created_idx").on(t.ownerId, t.jobId, t.createdAt),
  ],
);
