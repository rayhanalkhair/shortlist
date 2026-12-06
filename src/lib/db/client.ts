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
  // An idle connection can be dropped by the server or Neon at any time. node-postgres re-emits that
  // as an "error" on the pool, and with no listener Node treats it as an uncaught exception and ends
  // the process. The pool discards the dead client and opens a new one on the next query.
  pool.on("error", (error) => {
    console.error("Idle database connection failed:", error.message);
  });
  return { db: drizzle({ client: pool }), pool };
}

export type AppDb = ReturnType<typeof createDb>["db"];
