import { createPgDb } from "../db/harness.ts";
import { defineExtractSuite } from "./extract-suite.ts";
import { defineIngestSuite } from "./ingest-suite.ts";
import { defineLeadSuite } from "./leads-suite.ts";
import { definePrefsSuite } from "./prefs-suite.ts";
import { defineRunSuite } from "./run-suite.ts";
import { defineTriageSuite } from "./triage-suite.ts";
import { defineWatchlistSuite } from "./watchlist-suite.ts";

const url = process.env.TEST_PG_URL;

defineIngestSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineExtractSuite("real Postgres", () => createPgDb(url ?? ""), !url);
definePrefsSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineTriageSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineLeadSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineRunSuite("real Postgres", () => createPgDb(url ?? ""), !url);
defineWatchlistSuite("real Postgres", () => createPgDb(url ?? ""), !url);
