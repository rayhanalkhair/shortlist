import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Client, Pool } from "pg";

export type TestDbHandle = {
  db: PgAsyncDatabase<PgQueryResultHKT>;
  /** Applies whatever migrations of `folder` have not run yet. */
  migrate: (folder?: string) => Promise<void>;
  close: () => Promise<void>;
};

const MIGRATIONS = join(process.cwd(), "drizzle");

/** In-memory Postgres (WASM) with the real migrations applied. */
export async function createPgliteDb(folder = MIGRATIONS): Promise<TestDbHandle> {
  const client = new PGlite();
  const db = drizzlePglite({ client });
  const migrate = (from = MIGRATIONS) => migratePglite(db, { migrationsFolder: from });
  await migrate(folder);
  return {
    db,
    migrate: async (from) => {
      await migrate(from);
    },
    close: () => client.close(),
  };
}

/**
 * A fresh throwaway database on a real Postgres server, with the real migrations applied.
 * `adminUrl` must point at a role that may CREATE DATABASE (see docker-compose.test.yml).
 */
export async function createPgDb(adminUrl: string, folder = MIGRATIONS): Promise<TestDbHandle> {
  const name = `app_test_${randomBytes(6).toString("hex")}`;
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString() });
  // `DROP DATABASE ... WITH (FORCE)` can reach a connection that is still closing; the server then
  // sends "terminating connection" (57P01), which the pool re-emits. Without a listener Node treats
  // that as an unhandled error and fails the whole run, although every test passed.
  pool.on("error", () => undefined);
  const db = drizzleNodePg({ client: pool });
  await migrateNodePg(db, { migrationsFolder: folder });

  return {
    db,
    migrate: async (from = MIGRATIONS) => {
      await migrateNodePg(db, { migrationsFolder: from });
    },
    close: async () => {
      await pool.end();
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.end();
    },
  };
}
