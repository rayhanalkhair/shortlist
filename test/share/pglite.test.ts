import { createPgliteDb } from "../db/harness.ts";
import { defineShareSchemaSuite } from "./schema-suite.ts";

defineShareSchemaSuite("PGlite", createPgliteDb);
