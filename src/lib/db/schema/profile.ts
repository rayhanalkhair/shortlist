import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const itemKind = pgEnum("item_kind", [
  "experience",
  "project",
  "education",
  "certification",
]);

export interface ProfileLink {
  label: string;
  url: string;
}
export interface Bullet {
  id: string;
  text: string;
}

/** One row per owner. */
export const profile = pgTable("profile", {
  ownerId: uuid("owner_id")
    .primaryKey()
    .references(() => user.id),
  fullName: text("full_name").notNull(),
  headline: text("headline"),
  email: text("email"),
  phone: text("phone"),
  location: text("location"),
  links: jsonb("links").$type<ProfileLink[]>().notNull().default([]),
  summary: text("summary"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const profileItems = pgTable(
  "profile_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    kind: itemKind("kind").notNull(),
    title: text("title").notNull(),
    org: text("org"),
    location: text("location"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    isCurrent: boolean("is_current").notNull().default(false),
    bullets: jsonb("bullets").$type<Bullet[]>().notNull().default([]),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("profile_items_owner_kind_sort_idx").on(t.ownerId, t.kind, t.sortOrder)],
);

export const skills = pgTable(
  "skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    name: text("name").notNull(),
    category: text("category"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("skills_owner_name_unique").on(t.ownerId, sql`lower(${t.name})`)],
);
