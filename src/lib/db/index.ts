import "server-only";
import { env } from "@/lib/env";
import { createDb } from "./client";

// One pool per server process. Kept on globalThis so dev hot reloads do not open a new pool each time.
const holder = globalThis as unknown as { __appDb?: ReturnType<typeof createDb> };

export function getDb() {
  holder.__appDb ??= createDb(env.DATABASE_URL);
  return holder.__appDb.db;
}
