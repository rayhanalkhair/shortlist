import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * node-postgres Pool against Neon's pooled URL (D8: `pg` everywhere, for interactive transactions).
 * The caller owns the pool and ends it on shutdown. Reading `DATABASE_URL` happens in the env
 * module added with auth (1.5), so this stays a plain factory that tests can call.
 */
export function createDb(connectionString: string, options: { max?: number } = {}) {
  const pool = new Pool({
    connectionString,
    ...(options.max !== undefined && { max: options.max }),
  });
  return { db: drizzle({ client: pool }), pool };
}

export type AppDb = ReturnType<typeof createDb>["db"];
