import { createPgliteDb } from "../db/harness.ts";
import { defineProfileSuite } from "./suite.ts";

defineProfileSuite("PGlite", createPgliteDb);
