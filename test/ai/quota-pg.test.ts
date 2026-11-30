import { createPgDb } from "../db/harness.ts";
import { defineQuotaSuite } from "./quota-suite.ts";

// Skipped unless TEST_PG_URL is set; run with `pnpm test:pg`. Only a real server proves the
// advisory lock under true concurrency (PGlite runs one connection, so it serialises everything).
const url = process.env.TEST_PG_URL;

defineQuotaSuite("real Postgres", () => createPgDb(url ?? ""), !url);
