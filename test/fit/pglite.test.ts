import { createPgliteDb } from "../db/harness.ts";
import { defineFitSuite } from "./suite.ts";

defineFitSuite("PGlite", createPgliteDb);
