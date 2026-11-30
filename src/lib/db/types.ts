import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/** Any Drizzle Postgres database: node-postgres in the app, PGlite or real Postgres in tests. */
export type Db = PgAsyncDatabase<PgQueryResultHKT>;
