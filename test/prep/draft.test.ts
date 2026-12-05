import { createPgliteDb } from "../db/harness.ts";
import { defineDraftSuite } from "./draft-suite.ts";

defineDraftSuite("PGlite", createPgliteDb);
