import { createPgDb } from "../db/harness.ts";
import { defineImportParseSuite } from "./parse-suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineImportParseSuite("real Postgres", () => createPgDb(url ?? ""), !url);
