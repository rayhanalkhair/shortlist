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
  close: () => Promise<void>;
};

const MIGRATIONS = join(process.cwd(), "drizzle");

/** In-memory Postgres (WASM) with the real migrations applied. */
export async function createPgliteDb(): Promise<TestDbHandle> {
  const client = new PGlite();
  const db = drizzlePglite({ client });
  await migratePglite(db, { migrationsFolder: MIGRATIONS });
  return { db, close: () => client.close() };
}

/**
 * A fresh throwaway database on a real Postgres server, with the real migrations applied.
 * `adminUrl` must point at a role that may CREATE DATABASE (see docker-compose.test.yml).
 */
export async function createPgDb(adminUrl: string): Promise<TestDbHandle> {
  const name = `app_test_${randomBytes(6).toString("hex")}`;
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString() });
  const db = drizzleNodePg({ client: pool });
  await migrateNodePg(db, { migrationsFolder: MIGRATIONS });

  return {
    db,
    close: async () => {
      await pool.end();
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.end();
    },
  };
}
