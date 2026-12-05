import { createPgliteDb } from "../db/harness.ts";
import { defineJobSuite } from "./suite.ts";

defineJobSuite("PGlite", createPgliteDb);
