import { createPgliteDb } from "../db/harness.ts";
import { defineImportApplySuite } from "./apply-suite.ts";

defineImportApplySuite("PGlite", createPgliteDb);
