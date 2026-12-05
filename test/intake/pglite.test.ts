import { createPgliteDb } from "../db/harness.ts";
import { defineExtractSuite } from "./extract-suite.ts";
import { defineIngestSuite } from "./ingest-suite.ts";
import { defineLeadSuite } from "./leads-suite.ts";
import { definePrefsSuite } from "./prefs-suite.ts";
import { defineRunSuite } from "./run-suite.ts";
import { defineTriageSuite } from "./triage-suite.ts";
import { defineWatchlistSuite } from "./watchlist-suite.ts";

defineIngestSuite("PGlite", createPgliteDb);
defineExtractSuite("PGlite", createPgliteDb);
definePrefsSuite("PGlite", createPgliteDb);
defineTriageSuite("PGlite", createPgliteDb);
defineLeadSuite("PGlite", createPgliteDb);
defineRunSuite("PGlite", createPgliteDb);
defineWatchlistSuite("PGlite", createPgliteDb);
