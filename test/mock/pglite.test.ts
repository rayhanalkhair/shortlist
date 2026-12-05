import { createPgliteDb } from "../db/harness.ts";
import { defineMockSuite } from "./suite.ts";

defineMockSuite("PGlite", createPgliteDb);
