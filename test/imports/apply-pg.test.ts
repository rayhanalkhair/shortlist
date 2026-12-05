import { createPgDb } from "../db/harness.ts";
import { defineImportApplySuite } from "./apply-suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineImportApplySuite("real Postgres", () => createPgDb(url ?? ""), !url);
