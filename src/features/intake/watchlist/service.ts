import { and, asc, eq, sql } from "drizzle-orm";
import { watchCompanies } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { parseCareersUrl } from "./url";

/** Each company is one request in a 50-second run, and its postings are stored. */
export const WATCH_MAX = 30;
const NAME_CHARS = 80;

export type WatchCompany = Pick<
  typeof watchCompanies.$inferSelect,
  "id" | "name" | "ats" | "boardToken" | "active"
>;

export function listCompanies(db: Db, ownerId: string): Promise<WatchCompany[]> {
  return db
    .select({
      id: watchCompanies.id,
      name: watchCompanies.name,
      ats: watchCompanies.ats,
      boardToken: watchCompanies.boardToken,
      active: watchCompanies.active,
    })
    .from(watchCompanies)
    .where(eq(watchCompanies.ownerId, ownerId))
    .orderBy(asc(watchCompanies.name), asc(watchCompanies.id));
}

const titleCase = (token: string) =>
  token
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ") || token;

export async function addCompany(
  db: Db,
  ownerId: string,
  input: { url: string; name: string },
): Promise<Result<{ id: string; name: string }>> {
  const board = parseCareersUrl(input.url);
  if (!board) {
    return fail(
      "validation",
      "That is not a careers page this app can read. Paste an address on boards.greenhouse.io, jobs.lever.co or jobs.ashbyhq.com.",
    );
  }
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(watchCompanies)
    .where(eq(watchCompanies.ownerId, ownerId));
  if ((count?.n ?? 0) >= WATCH_MAX) {
    return fail(
      "validation",
      `The watchlist holds ${String(WATCH_MAX)} companies. Remove one first.`,
    );
  }
  const name =
    input.name.replaceAll("\u0000", "").replace(/\s+/g, " ").trim().slice(0, NAME_CHARS) ||
    titleCase(board.boardToken);
  const [row] = await db
    .insert(watchCompanies)
    .values({ ownerId, name, ...board })
    .onConflictDoNothing()
    .returning({ id: watchCompanies.id, name: watchCompanies.name });
  return row ? ok(row) : fail("conflict", "That company is already on the watchlist.");
}

const GONE = "That company is no longer on the watchlist.";
const mine = (ownerId: string, id: string) =>
  and(eq(watchCompanies.id, id), eq(watchCompanies.ownerId, ownerId));

export async function setCompanyActive(
  db: Db,
  ownerId: string,
  id: string,
  active: boolean,
): Promise<Result<{ active: boolean }>> {
  const [row] = await db
    .update(watchCompanies)
    .set({ active })
    .where(mine(ownerId, id))
    .returning({ active: watchCompanies.active });
  return row ? ok(row) : fail("not_found", GONE);
}

/** Leads already found stay in the inbox. */
export async function removeCompany(
  db: Db,
  ownerId: string,
  id: string,
): Promise<Result<{ removed: true }>> {
  const rows = await db
    .delete(watchCompanies)
    .where(mine(ownerId, id))
    .returning({ id: watchCompanies.id });
  return rows.length > 0 ? ok({ removed: true }) : fail("not_found", GONE);
}
