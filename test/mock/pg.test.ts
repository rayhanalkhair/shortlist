import { createPgDb } from "../db/harness.ts";
import { defineAnswerSuite } from "./answer-suite.ts";
import { defineSaveSuite } from "./save-suite.ts";
import { defineMockSuite } from "./suite.ts";
import { defineSummarySuite } from "./summary-suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineMockSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineAnswerSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineSummarySuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineSaveSuite("real Postgres", () => createPgDb(url ?? ""), !url);
