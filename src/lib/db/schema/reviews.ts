import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { aiCalls } from "./ai-calls";
import { user } from "./auth";
import { resumeVersions } from "./resumes";
import { shareLinks } from "./share";

/** `human` reviews come in through a share link. */
export const reviewType = pgEnum("review_type", ["ai", "human"]);

export interface ReviewItem {
  section: string;
  /** The entry or bullet meant, in words, or null for the section as a whole. */
  target: string | null;
  severity: "low" | "medium" | "high";
  issue: string;
  suggestion: string;
}

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    resumeVersionId: uuid("resume_version_id")
      .notNull()
      .references(() => resumeVersions.id, { onDelete: "restrict" }),
    type: reviewType("type").notNull(),
    reviewerName: text("reviewer_name"),
    shareLinkId: uuid("share_link_id").references(() => shareLinks.id, { onDelete: "restrict" }),
    score: integer("score"),
    summary: text("summary").notNull(),
    items: jsonb("items").$type<ReviewItem[]>().notNull(),
    aiCallId: uuid("ai_call_id").references(() => aiCalls.id),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    check("reviews_score_check", sql`${t.score} between 0 and 100`),
    check(
      "reviews_human_check",
      sql`${t.type} <> 'human' or (${t.shareLinkId} is not null and ${t.reviewerName} is not null and char_length(${t.reviewerName}) between 1 and 80)`,
    ),
    index("reviews_version_created_idx").on(t.ownerId, t.resumeVersionId, t.createdAt),
    index("reviews_share_link_idx").on(t.shareLinkId),
  ],
);
