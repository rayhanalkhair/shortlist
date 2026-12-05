import { createPgliteDb } from "../db/harness.ts";
import { defineIngestSuite } from "./ingest-suite.ts";

defineIngestSuite("PGlite", createPgliteDb);
