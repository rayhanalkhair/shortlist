import { sql } from "drizzle-orm";
import {
  boolean,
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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { jobs } from "./jobs";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const textList = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

export const leadSource = pgEnum("lead_source", [
  "email_glints",
  "email_jobstreet",
  "email_linkedin",
  "email_other",
  "himalayas",
  "remoteok",
  "jobicy",
  "greenhouse",
  "lever",
  "ashby",
]);
export const leadStatus = pgEnum("lead_status", ["new", "dismissed", "promoted"]);
export const emailStatus = pgEnum("inbound_email_status", [
  "received",
  "extracted",
  "ignored",
  "failed",
]);
export const watchAts = pgEnum("watch_ats", ["greenhouse", "lever", "ashby"]);
export const jobRunKind = pgEnum("job_run_kind", ["intake"]);
export const jobRunStatus = pgEnum("job_run_status", ["running", "done", "partial", "failed"]);

export const searchPrefs = pgTable(
  "search_prefs",
  {
    ownerId: uuid("owner_id")
      .primaryKey()
      .references(() => user.id),
    targetTitles: textList("target_titles"),
    locations: textList("locations"),
    remoteOk: boolean("remote_ok").notNull().default(false),
    minSalary: numeric("min_salary", { mode: "number" }),
    minSalaryCurrency: char("min_salary_currency", { length: 3 }),
    excludeKeywords: textList("exclude_keywords"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "search_prefs_salary_check",
      sql`(${t.minSalary} is null) = (${t.minSalaryCurrency} is null) and (${t.minSalary} is null or ${t.minSalary} >= 0)`,
    ),
  ],
);

export const inboundEmails = pgTable(
  "inbound_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    /** The transport's own id for the message (the Gmail message id), for dedupe. */
    messageId: text("message_id").notNull(),
    fromAddress: text("from_address").notNull(),
    envelopeFrom: text("envelope_from"),
    senderVerified: boolean("sender_verified").notNull(),
    source: leadSource("source").notNull(),
    subject: text("subject").notNull(),
    receivedAt: ts("received_at").notNull(),
    /** Readable text with link aliases in place of addresses; cleared once nothing is left to do. */
    text: text("text"),
    /** `links[0]` is alias `l1`. Extracted in code, cleared with the text. */
    links: jsonb("links").$type<string[]>(),
    status: emailStatus("status").notNull().default("received"),
    leadCount: integer("lead_count").notNull().default(0),
    attempts: integer("attempts").notNull().default(0),
    /** The next chunk to extract, so a deferred long alert continues instead of restarting. */
    nextChunk: integer("next_chunk").notNull().default(0),
    aiCallId: uuid("ai_call_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("inbound_emails_message_unique").on(t.ownerId, t.messageId),
    index("inbound_emails_status_idx").on(t.ownerId, t.status),
  ],
);

export const jobLeads = pgTable(
  "job_leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    source: leadSource("source").notNull(),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    company: text("company"),
    location: text("location"),
    snippet: text("snippet"),
    description: text("description"),
    postedAt: ts("posted_at"),
    /** When the source says the posting closes. */
    expiresAt: ts("expires_at"),
    /** When a feed or board last listed it; pruning spares what is still listed. */
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    triageScore: integer("triage_score"),
    triageReason: text("triage_reason"),
    status: leadStatus("status").notNull().default("new"),
    /** The only link between a lead and a job (spec §12). */
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "restrict" }),
    inboundEmailId: uuid("inbound_email_id").references(() => inboundEmails.id, {
      onDelete: "set null",
    }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("job_leads_external_unique").on(t.ownerId, t.source, t.externalId),
    index("job_leads_inbox_idx").on(t.ownerId, t.status, t.triageScore.desc()),
  ],
);

export const jobRuns = pgTable(
  "job_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    kind: jobRunKind("kind").notNull(),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    status: jobRunStatus("status").notNull().default("running"),
    cursor: jsonb("cursor").$type<Record<string, unknown>>().notNull().default({}),
    stats: jsonb("stats").$type<Record<string, number>>().notNull().default({}),
  },
  (t) => [
    uniqueIndex("job_runs_one_running")
      .on(t.ownerId, t.kind)
      .where(sql`${t.status} = 'running'`),
  ],
);

export const watchCompanies = pgTable(
  "watch_companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    name: text("name").notNull(),
    ats: watchAts("ats").notNull(),
    boardToken: text("board_token").notNull(),
    /** Lever has a separate EU instance on its own host. */
    eu: boolean("eu").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("watch_companies_board_unique").on(t.ownerId, t.ats, t.boardToken),
    check("watch_companies_token_check", sql`${t.boardToken} ~ '^[a-z0-9-]{1,64}$'`),
  ],
);
