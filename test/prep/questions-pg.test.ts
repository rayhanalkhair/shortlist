import { createPgDb } from "../db/harness.ts";
import { defineQuestionSuite } from "./questions-suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineQuestionSuite("real Postgres", () => createPgDb(url ?? ""), !url);
