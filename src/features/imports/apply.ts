import { and, eq } from "drizzle-orm";
import { addSkills, createItem, getBank, upsertProfile } from "@/features/profile/service";
import { resumeImports } from "@/lib/db/schema/index";
import type { Db } from "@/lib/db/types";
import { fail, ok, type Result } from "@/lib/result";
import { ImportParse } from "./schema";

export interface AppliedImport {
  entries: number;
  skills: number;
}

const waiting = (ownerId: string, importId: string) =>
  and(
    eq(resumeImports.id, importId),
    eq(resumeImports.ownerId, ownerId),
    eq(resumeImports.status, "parsed"),
  );

const GONE = "That import is no longer waiting for review.";

/**
 * Write a reviewed import into the profile bank, all or nothing (spec §6.1), then clear its text and
 * parse (D6). Existing details are kept and only blank ones are filled; entries are appended after
 * the existing ones of the same kind; skills merge by name, ignoring case. The import row is locked
 * first, so a double click applies once.
 */
export async function applyImport(
  db: Db,
  ownerId: string,
  importId: string,
): Promise<Result<AppliedImport>> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(resumeImports)
      .where(waiting(ownerId, importId))
      .for("update");
    if (!row) return fail("not_found", GONE);
    const read = ImportParse.safeParse(row.parsed);
    if (!read.success) {
      return fail("schema", "This import cannot be read. Discard it and import again.");
    }
    const parsed = read.data;

    const { profile } = await getBank(tx, ownerId);
    const header = parsed.header;
    // A service failure inside the transaction must roll it back, so it is thrown, not returned.
    must(
      await upsertProfile(tx, ownerId, {
        fullName: profile?.fullName || header.fullName,
        headline: profile?.headline ?? header.headline,
        email: profile?.email ?? header.email,
        phone: profile?.phone ?? header.phone,
        location: profile?.location ?? header.location,
        links: profile && profile.links.length > 0 ? profile.links : header.links,
        summary: profile?.summary ?? parsed.summary,
      }),
    );

    for (const item of parsed.items) {
      must(
        await createItem(tx, ownerId, {
          kind: item.kind,
          title: item.title,
          org: item.org,
          location: item.location,
          startDate: item.startDate,
          endDate: item.endDate,
          isCurrent: item.isCurrent,
          bullets: item.bullets.map((text) => ({ text })),
          tags: [],
        }),
      );
    }
    const skills = must(await addSkills(tx, ownerId, parsed.skills));

    await tx
      .update(resumeImports)
      .set({ status: "applied", rawText: null, parsed: null, resolvedAt: new Date() })
      .where(waiting(ownerId, importId));

    return ok({ entries: parsed.items.length, skills: skills.length });
  });
}

/** Throw away an unreviewed import: its text and parse are cleared and nothing reaches the bank. */
export async function discardImport(
  db: Db,
  ownerId: string,
  importId: string,
): Promise<Result<{ id: string }>> {
  const [row] = await db
    .update(resumeImports)
    .set({ status: "discarded", rawText: null, parsed: null, resolvedAt: new Date() })
    .where(waiting(ownerId, importId))
    .returning({ id: resumeImports.id });
  return row ? ok(row) : fail("not_found", GONE);
}

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`import apply failed: ${result.error.code}`);
  return result.data;
}
