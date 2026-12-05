import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { resumeVersions } from "./resumes";
import { reviews } from "./reviews";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * An expiring link to one frozen resume version (S22). Only the sha256 of the token is stored. A
 * hand-written trigger refuses a version that is not a frozen one of the same owner.
 */
export const shareLinks = pgTable(
  "share_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    resumeVersionId: uuid("resume_version_id")
      .notNull()
      .references(() => resumeVersions.id, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull(),
    /** The owner's own note. Never shown to the reviewer. */
    label: text("label").notNull(),
    showContact: boolean("show_contact").notNull().default(false),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    /** Submit attempts in the current window: the guest rate limit. */
    submitWindowAt: ts("submit_window_at"),
    submitCount: integer("submit_count").notNull().default(0),
  },
  (t) => [
    unique("share_links_token_hash_unique").on(t.tokenHash),
    check("share_links_token_hash_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check("share_links_label_check", sql`char_length(${t.label}) between 1 and 80`),
    index("share_links_owner_created_idx").on(t.ownerId, t.createdAt),
  ],
);

/** One comment of a human review. */
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => reviews.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    targetRef: text("target_ref"),
    text: text("text").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("comments_text_check", sql`char_length(${t.text}) between 1 and 2000`),
    index("comments_review_idx").on(t.reviewId),
  ],
);
