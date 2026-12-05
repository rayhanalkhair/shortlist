import { createPgliteDb } from "../db/harness.ts";
import { defineCoverLetterSuite } from "./suite.ts";

defineCoverLetterSuite("PGlite", createPgliteDb);
