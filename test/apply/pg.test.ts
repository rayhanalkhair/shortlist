import { createPgDb } from "../db/harness.ts";
import { defineApplyMigrationSuite } from "./migration-suite.ts";
import { defineAnswerBankSuite } from "./answers-suite.ts";
import { defineApplySuite } from "./suite.ts";
import { defineWhySuite } from "./why-suite.ts";

// Skipped unless TEST_PG_URL is set (`pnpm test:pg`).
const url = process.env.TEST_PG_URL;

defineApplySuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineApplyMigrationSuite("real Postgres", (folder) => createPgDb(url ?? "", folder), !url);
defineAnswerBankSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineWhySuite("real Postgres", () => createPgDb(url ?? ""), !url);
