import { defineShareOwnerSuite } from "./owner-suite.ts";
import { defineShareSubmitSuite } from "./submit-suite.ts";
import { defineShareServiceSuite } from "./service-suite.ts";
import { createPgDb } from "../db/harness.ts";
import { defineShareSchemaSuite } from "./schema-suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineShareSchemaSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineShareServiceSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineShareSubmitSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineShareOwnerSuite("real Postgres", () => createPgDb(url ?? ""), !url);
