import { createPgliteDb } from "./harness.ts";
import { defineDbSuite } from "./suite.ts";

defineDbSuite("PGlite", createPgliteDb);
