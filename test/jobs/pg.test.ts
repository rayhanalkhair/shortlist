import { createPgDb } from "../db/harness.ts";
import { defineJobSuite } from "./suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineJobSuite("real Postgres", () => createPgDb(url ?? ""), !url);
