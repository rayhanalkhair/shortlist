import { createPgliteDb } from "../db/harness.ts";
import { defineStorySuite } from "./suite.ts";

defineStorySuite("PGlite", createPgliteDb);
