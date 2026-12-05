import { createPgDb } from "../db/harness.ts";
import { defineCoverLetterSuite } from "./suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineCoverLetterSuite("real Postgres", () => createPgDb(url ?? ""), !url);
