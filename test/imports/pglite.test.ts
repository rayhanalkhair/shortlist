import { createPgliteDb } from "../db/harness.ts";
import { defineImportParseSuite } from "./parse-suite.ts";

defineImportParseSuite("PGlite", createPgliteDb);
