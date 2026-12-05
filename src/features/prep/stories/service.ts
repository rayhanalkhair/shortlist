import { createHash } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getBank, type Bank } from "@/features/profile/service";
import { profileItems, starStories, starStoryItems } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { verifyStory, type VerifyStory } from "@/lib/verify/story";
import { StoryInput } from "./schema";

export type StoryRow = typeof starStories.$inferSelect;

export interface Story {
  row: StoryRow;
  itemIds: string[];
  /** Identifies what is on screen, so nothing else is saved over or approved. */
  revision: string;
  /** Checked against the bank as it is now. */
  errors: string[];
  warnings: string[];
  /** Approved, and everything that approval covered still holds. Only these are used elsewhere. */
  approved: boolean;
  /** Approved once, but the bank has changed under it. */
  needsReview: boolean;
  /** Saved from a mock interview answer, which backs it along with its entries. */
  fromAnswer: boolean;
}

const GONE = "That story no longer exists.";
const STALE = "This story changed since you opened it. Reload the page.";
const UNKNOWN_ITEM = "One of those entries is no longer in your profile.";

const content = (row: VerifyStory): VerifyStory => ({
  title: row.title,
  situation: row.situation,
  task: row.task,
  action: row.action,
  result: row.result,
  tags: row.tags,
});

const revisionOf = (row: StoryRow, itemIds: string[]) =>
  createHash("sha256")
    .update(JSON.stringify([content(row), [...itemIds].sort()]))
    .digest("hex");

const owned = (ownerId: string, id: string) =>
  and(eq(starStories.id, id), eq(starStories.ownerId, ownerId));

function stillCovered(row: StoryRow, itemIds: string[], warnings: string[]): boolean {
  const confirmed = new Set(row.approval?.confirmed.map((w) => w.toLowerCase()));
  return (
    row.approval !== null &&
    row.approval.itemIds.every((id) => itemIds.includes(id)) &&
    warnings.every((w) => confirmed.has(w.toLowerCase()))
  );
}

function toStory(row: StoryRow, itemIds: string[], bank: Bank): Story {
  const verdict = verifyStory(row, itemIds, bank, row.answerSource);
  const marked = row.status === "approved";
  const approved =
    marked && verdict.errors.length === 0 && stillCovered(row, itemIds, verdict.warnings);
  return {
    row,
    itemIds,
    revision: revisionOf(row, itemIds),
    ...verdict,
    approved,
    needsReview: marked && !approved,
    fromAnswer: row.answerSource !== null,
  };
}

async function linksOf(db: Db, ownerId: string, storyIds: string[]) {
  const links = new Map<string, string[]>();
  if (storyIds.length === 0) return links;
  const rows = await db
    .select()
    .from(starStoryItems)
    .where(and(eq(starStoryItems.ownerId, ownerId), inArray(starStoryItems.storyId, storyIds)))
    .orderBy(starStoryItems.itemId);
  for (const row of rows) links.set(row.storyId, [...(links.get(row.storyId) ?? []), row.itemId]);
  return links;
}

/** The whole bank of stories, newest first. */
export async function listStories(db: Db, ownerId: string): Promise<Story[]> {
  const rows = await db
    .select()
    .from(starStories)
    .where(eq(starStories.ownerId, ownerId))
    .orderBy(desc(starStories.createdAt), desc(starStories.id));
  const links = await linksOf(
    db,
    ownerId,
    rows.map((r) => r.id),
  );
  const bank = await getBank(db, ownerId);
  return rows.map((row) => toStory(row, links.get(row.id) ?? [], bank));
}

export async function getStory(db: Db, ownerId: string, id: string): Promise<Story | null> {
  const [row] = await db.select().from(starStories).where(owned(ownerId, id));
  if (!row) return null;
  const links = await linksOf(db, ownerId, [id]);
  return toStory(row, links.get(id) ?? [], await getBank(db, ownerId));
}

/** Every linked item must be the owner's own. */
async function ownsItems(db: Db, ownerId: string, itemIds: string[]): Promise<boolean> {
  if (itemIds.length === 0) return true;
  const rows = await db
    .select({ id: profileItems.id })
    .from(profileItems)
    .where(and(eq(profileItems.ownerId, ownerId), inArray(profileItems.id, itemIds)));
  return rows.length === itemIds.length;
}

async function link(db: Db, ownerId: string, storyId: string, itemIds: string[]) {
  if (itemIds.length === 0) return;
  await db.insert(starStoryItems).values(itemIds.map((itemId) => ({ ownerId, storyId, itemId })));
}

/** Parse and check a story before it is written (D5: create and edit). */
async function checked(db: Db, ownerId: string, input: StoryInput, answer: string | null) {
  const parsed = StoryInput.safeParse(input);
  if (!parsed.success) {
    return fail("validation", parsed.error.issues[0]?.message ?? "Invalid input.");
  }
  const { itemIds, ...story } = parsed.data;
  if (!(await ownsItems(db, ownerId, itemIds))) return fail("validation", UNKNOWN_ITEM);
  const { errors } = verifyStory(story, itemIds, await getBank(db, ownerId), answer);
  if (errors.length > 0) return fail("validation", errors.slice(0, 3).join(" "));
  return ok({ story, itemIds });
}

/**
 * Add a story. It is a draft until approved. `answerSource` is a stored mock answer of this owner's
 * (see mock/save.ts), never text from a client.
 */
export async function createStory(
  db: Db,
  ownerId: string,
  input: StoryInput,
  answerSource: string | null = null,
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    const next = await checked(tx, ownerId, input, answerSource);
    if (!next.ok) return next;
    const [row] = await tx
      .insert(starStories)
      .values({ ownerId, answerSource, ...next.data.story })
      .returning({ id: starStories.id });
    if (!row) throw new Error("story insert returned no row");
    await link(tx, ownerId, row.id, next.data.itemIds);
    return ok(row);
  });
}

/** The story, locked for the rest of the transaction, if it is still what the person saw. */
async function lockSeen(
  db: Db,
  ownerId: string,
  id: string,
  revision: string,
): Promise<Result<{ row: StoryRow; itemIds: string[] }>> {
  const [row] = await db.select().from(starStories).where(owned(ownerId, id)).for("update");
  if (!row) return fail("not_found", GONE);
  const itemIds = (await linksOf(db, ownerId, [id])).get(id) ?? [];
  return revisionOf(row, itemIds) === revision ? ok({ row, itemIds }) : fail("conflict", STALE);
}

/** Replace a story's text and links. Any change makes it a draft again. */
export async function saveStory(
  db: Db,
  ownerId: string,
  id: string,
  input: StoryInput,
  revision: string,
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    const seen = await lockSeen(tx, ownerId, id, revision);
    if (!seen.ok) return seen;
    const next = await checked(tx, ownerId, input, seen.data.row.answerSource);
    if (!next.ok) return next;
    await tx
      .update(starStories)
      .set({ ...next.data.story, status: "draft", approval: null, updatedAt: new Date() })
      .where(owned(ownerId, id));
    await tx
      .delete(starStoryItems)
      .where(and(eq(starStoryItems.ownerId, ownerId), eq(starStoryItems.storyId, id)));
    await link(tx, ownerId, id, next.data.itemIds);
    return ok({ id });
  });
}

/** Approve a story: checked again against the bank, and every warning confirmed. */
export async function approveStory(
  db: Db,
  ownerId: string,
  id: string,
  acknowledged: string[],
  revision: string,
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    const seen = await lockSeen(tx, ownerId, id, revision);
    if (!seen.ok) return seen;
    const { row, itemIds } = seen.data;
    const bank = await getBank(tx, ownerId);
    const { errors, warnings } = verifyStory(row, itemIds, bank, row.answerSource);
    if (errors.length > 0) return fail("validation", errors.slice(0, 3).join(" "));
    const confirmed = new Set(acknowledged.map((w) => w.toLowerCase()));
    const open = warnings.filter((w) => !confirmed.has(w.toLowerCase()));
    if (open.length > 0) {
      return fail("validation", `Confirm each warning first: ${open.join(", ")}.`);
    }
    await tx
      .update(starStories)
      .set({
        status: "approved",
        approval: { itemIds, confirmed: warnings },
        updatedAt: new Date(),
      })
      .where(owned(ownerId, id));
    return ok({ id });
  });
}

export async function deleteStory(
  db: Db,
  ownerId: string,
  id: string,
): Promise<Result<{ id: string }>> {
  const [gone] = await db
    .delete(starStories)
    .where(owned(ownerId, id))
    .returning({ id: starStories.id });
  return gone ? ok(gone) : fail("not_found", GONE);
}
