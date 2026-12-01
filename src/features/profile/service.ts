import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/types";
import { profile, profileItems, skills } from "@/lib/db/schema/index";
import { fail, ok, type Result } from "@/lib/result";
import {
  toDbDate,
  type ItemInput,
  type MoveDirection,
  type ProfileInput,
  type SkillInput,
} from "./schema";

export type ProfileRow = typeof profile.$inferSelect;
export type ProfileItemRow = typeof profileItems.$inferSelect;
export type SkillRow = typeof skills.$inferSelect;

export interface Bank {
  profile: ProfileRow | null;
  items: ProfileItemRow[];
  skills: SkillRow[];
}

type Kind = ProfileItemRow["kind"];

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/** The order every read and every reorder uses. Ties fall back to age, then id, so it is total. */
const itemOrder = [
  asc(profileItems.kind),
  asc(profileItems.sortOrder),
  asc(profileItems.createdAt),
  asc(profileItems.id),
];

/** Everything the owner has in the bank, in display order. Every query filters by owner. */
export async function getBank(db: Db, ownerId: string): Promise<Bank> {
  const [header] = await db.select().from(profile).where(eq(profile.ownerId, ownerId));
  const items = await db
    .select()
    .from(profileItems)
    .where(eq(profileItems.ownerId, ownerId))
    .orderBy(...itemOrder);
  const skillRows = await db
    .select()
    .from(skills)
    .where(eq(skills.ownerId, ownerId))
    .orderBy(asc(skills.createdAt), asc(skills.id));
  return { profile: header ?? null, items, skills: skillRows };
}

/** One row per owner. The form always sends the whole header, so a field left out is cleared. */
export async function upsertProfile(
  db: Db,
  ownerId: string,
  input: ProfileInput,
): Promise<Result<ProfileRow>> {
  const values = {
    fullName: input.fullName.trim(),
    headline: clean(input.headline),
    email: clean(input.email),
    phone: clean(input.phone),
    location: clean(input.location),
    links: input.links ?? [],
    summary: clean(input.summary),
    updatedAt: new Date(),
  };
  const [row] = await db
    .insert(profile)
    .values({ ownerId, ...values })
    .onConflictDoUpdate({ target: profile.ownerId, set: values })
    .returning();
  if (!row) throw new Error("profile upsert returned no row");
  return ok(row);
}

/** Close gaps and break ties so a kind's sort orders are exactly 0..n-1. */
async function renumber(db: Db, ownerId: string, kind: Kind): Promise<ProfileItemRow[]> {
  const rows = await db
    .select()
    .from(profileItems)
    .where(and(eq(profileItems.ownerId, ownerId), eq(profileItems.kind, kind)))
    .orderBy(...itemOrder);
  return applyOrder(db, rows);
}

async function applyOrder(db: Db, ordered: ProfileItemRow[]): Promise<ProfileItemRow[]> {
  const result: ProfileItemRow[] = [];
  for (const [index, row] of ordered.entries()) {
    if (row.sortOrder === index) {
      result.push(row);
      continue;
    }
    const [updated] = await db
      .update(profileItems)
      .set({ sortOrder: index })
      .where(and(eq(profileItems.id, row.id), eq(profileItems.ownerId, row.ownerId)))
      .returning();
    result.push(updated ?? { ...row, sortOrder: index });
  }
  return result;
}

/**
 * Bullet ids are stable: an id the item already owns is kept (through edits and reorders), anything
 * else, including an id the client made up or took from another item, gets a fresh uuid.
 */
function resolveBullets(existing: { id: string }[], incoming: ItemInput["bullets"]) {
  const owned = new Set(existing.map((b) => b.id));
  const used = new Set<string>();
  return (incoming ?? []).map((b) => {
    const keep = b.id !== undefined && owned.has(b.id) && !used.has(b.id);
    const id = keep && b.id !== undefined ? b.id : randomUUID();
    used.add(id);
    return { id, text: b.text.trim() };
  });
}

function itemValues(input: ItemInput) {
  const isCurrent = input.isCurrent ?? false;
  return {
    title: input.title.trim(),
    org: clean(input.org),
    location: clean(input.location),
    startDate: toDbDate(clean(input.startDate)),
    endDate: isCurrent ? null : toDbDate(clean(input.endDate)),
    isCurrent,
    tags: (input.tags ?? []).map((t) => t.trim()).filter((t) => t !== ""),
  };
}

export async function createItem(
  db: Db,
  ownerId: string,
  input: ItemInput,
): Promise<Result<ProfileItemRow>> {
  return db.transaction(async (tx) => {
    const [last] = await tx
      .select({ max: sql<number | null>`max(${profileItems.sortOrder})` })
      .from(profileItems)
      .where(and(eq(profileItems.ownerId, ownerId), eq(profileItems.kind, input.kind)));
    const sortOrder = (last?.max ?? -1) + 1;
    const [row] = await tx
      .insert(profileItems)
      .values({
        ownerId,
        kind: input.kind,
        ...itemValues(input),
        bullets: resolveBullets([], input.bullets),
        sortOrder,
      })
      .returning();
    if (!row) throw new Error("item insert returned no row");
    return ok(row);
  });
}

export async function updateItem(
  db: Db,
  ownerId: string,
  itemId: string,
  input: ItemInput,
): Promise<Result<ProfileItemRow>> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(profileItems)
      .where(and(eq(profileItems.id, itemId), eq(profileItems.ownerId, ownerId)))
      .for("update");
    if (!current) return fail("not_found", "That entry no longer exists.");
    if (current.kind !== input.kind) {
      return fail("validation", "An entry's type cannot be changed. Add a new one instead.");
    }
    const [row] = await tx
      .update(profileItems)
      .set({
        ...itemValues(input),
        bullets: resolveBullets(current.bullets, input.bullets),
        updatedAt: new Date(),
      })
      .where(and(eq(profileItems.id, itemId), eq(profileItems.ownerId, ownerId)))
      .returning();
    if (!row) return fail("not_found", "That entry no longer exists.");
    return ok(row);
  });
}

export async function deleteItem(
  db: Db,
  ownerId: string,
  itemId: string,
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    const [gone] = await tx
      .delete(profileItems)
      .where(and(eq(profileItems.id, itemId), eq(profileItems.ownerId, ownerId)))
      .returning({ id: profileItems.id, kind: profileItems.kind });
    if (!gone) return fail("not_found", "That entry no longer exists.");
    await renumber(tx, ownerId, gone.kind);
    return ok({ id: gone.id });
  });
}

/** Move one step up or down inside the item's kind. Returns that kind's items in the new order. */
export async function moveItem(
  db: Db,
  ownerId: string,
  itemId: string,
  direction: MoveDirection,
): Promise<Result<ProfileItemRow[]>> {
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ kind: profileItems.kind })
      .from(profileItems)
      .where(and(eq(profileItems.id, itemId), eq(profileItems.ownerId, ownerId)));
    if (!target) return fail("not_found", "That entry no longer exists.");

    const rows = await tx
      .select()
      .from(profileItems)
      .where(and(eq(profileItems.ownerId, ownerId), eq(profileItems.kind, target.kind)))
      .orderBy(...itemOrder);
    const from = rows.findIndex((r) => r.id === itemId);
    const to = direction === "up" ? from - 1 : from + 1;
    const a = rows[from];
    const b = rows[to];
    if (a && b) {
      rows[from] = b;
      rows[to] = a;
    }
    return ok(await applyOrder(tx, rows));
  });
}

/**
 * Add skills, merging by case-insensitive name. The first spelling wins; a category is filled in
 * only when the stored skill has none. Also used by the import apply step.
 */
export async function addSkills(
  db: Db,
  ownerId: string,
  input: SkillInput[],
): Promise<Result<SkillRow[]>> {
  // Merge inside the request first, so the same name twice is one write.
  const wanted = new Map<string, { name: string; category: string | null }>();
  for (const s of input) {
    const name = s.name.trim().replace(/\s+/g, " ");
    if (name === "") continue;
    const key = name.toLowerCase();
    const category = clean(s.category);
    const seen = wanted.get(key);
    if (!seen) wanted.set(key, { name, category });
    else if (seen.category === null && category !== null) seen.category = category;
  }

  return db.transaction(async (tx) => {
    const result: SkillRow[] = [];
    for (const [key, { name, category }] of wanted) {
      const [found] = await tx
        .select()
        .from(skills)
        .where(and(eq(skills.ownerId, ownerId), sql`lower(${skills.name}) = ${key}`));
      if (found) {
        if (found.category === null && category !== null) {
          const [updated] = await tx
            .update(skills)
            .set({ category })
            .where(and(eq(skills.id, found.id), eq(skills.ownerId, ownerId)))
            .returning();
          result.push(updated ?? found);
        } else {
          result.push(found);
        }
        continue;
      }
      const [created] = await tx
        .insert(skills)
        .values({ ownerId, name, category })
        .onConflictDoNothing()
        .returning();
      if (created) {
        result.push(created);
        continue;
      }
      // Lost a race on the unique index: the other writer's row is the merged one.
      const [raced] = await tx
        .select()
        .from(skills)
        .where(and(eq(skills.ownerId, ownerId), sql`lower(${skills.name}) = ${key}`));
      if (!raced) throw new Error("skill insert conflicted but no row exists");
      result.push(raced);
    }
    return ok(result);
  });
}

export async function removeSkill(
  db: Db,
  ownerId: string,
  skillId: string,
): Promise<Result<{ id: string }>> {
  const [gone] = await db
    .delete(skills)
    .where(and(eq(skills.id, skillId), eq(skills.ownerId, ownerId)))
    .returning({ id: skills.id });
  return gone ? ok(gone) : fail("not_found", "That skill no longer exists.");
}
