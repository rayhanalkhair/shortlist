import { createPgDb } from "./harness.ts";
import { defineDbSuite } from "./suite.ts";

// Skipped unless TEST_PG_URL is set. Run it with `pnpm test:pg`, which warns loudly when it is unset.
const url = process.env.TEST_PG_URL;

defineDbSuite("real Postgres", () => createPgDb(url ?? ""), !url);
