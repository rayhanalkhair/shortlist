import { createPgDb } from "../db/harness.ts";
import { defineStorySuite } from "./suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineStorySuite("real Postgres", () => createPgDb(url ?? ""), !url);
