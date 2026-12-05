import { createPgliteDb } from "../db/harness.ts";
import { defineExtractSuite } from "./extract-suite.ts";
import { defineIngestSuite } from "./ingest-suite.ts";
import { definePrefsSuite } from "./prefs-suite.ts";

defineIngestSuite("PGlite", createPgliteDb);
defineExtractSuite("PGlite", createPgliteDb);
definePrefsSuite("PGlite", createPgliteDb);
