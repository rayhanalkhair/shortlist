import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestDbHandle } from "../db/harness.ts";

/** The first migration of the apply kit; everything before it is the database already in use. */
const FIRST = "apply_tables";

/** Adding `applying` to a database that already holds jobs (plan 11.1). */
export function defineApplyMigrationSuite(
  label: string,
  setup: (folder: string) => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`apply migrations on a populated database (${label})`, () => {
    let handle: TestDbHandle;
    let before: string;
    beforeAll(async () => {
      const all = join(process.cwd(), "drizzle");
      const folders = readdirSync(all).sort();
      const first = folders.findIndex((name) => name.endsWith(FIRST));
      before = mkdtempSync(join(tmpdir(), "migrations-"));
      for (const name of folders.slice(0, first)) {
        cpSync(join(all, name), join(before, name), { recursive: true });
      }
      handle = await setup(before);
    }, 120_000);
    afterAll(async () => {
      await handle.close();
      rmSync(before, { recursive: true, force: true });
    });

    const statuses = async () => {
      const result = (await handle.db.execute(sql`select status from jobs order by status`)) as {
        rows: { status: string }[];
      };
      return result.rows.map((r) => r.status);
    };

    it("keeps the jobs there and then accepts applying", async () => {
      await handle.db.execute(
        sql`insert into "user" (id, name, email) values ('00000000-0000-4000-8000-0000000000aa', 'T', 'migrate@example.test')`,
      );
      for (const [hash, status] of [
        ["a", "saved"],
        ["b", "applied"],
      ] as const) {
        await handle.db.execute(
          sql`insert into jobs (owner_id, raw_text, content_hash, title, status)
              values ('00000000-0000-4000-8000-0000000000aa', 'post', ${hash}, 'Engineer', ${status})`,
        );
      }
      await expect(
        handle.db.execute(sql`update jobs set status = 'applying' where content_hash = 'a'`),
      ).rejects.toThrow();

      await handle.migrate();

      expect(await statuses()).toEqual(["saved", "applied"]);
      await handle.db.execute(sql`update jobs set status = 'applying' where content_hash = 'a'`);
      // The enum keeps the order of the list: applying sits before applied.
      expect(await statuses()).toEqual(["applying", "applied"]);
    });
  });
}
