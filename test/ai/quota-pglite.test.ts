import { createPgliteDb } from "../db/harness.ts";
import { defineQuotaSuite } from "./quota-suite.ts";

defineQuotaSuite("PGlite", createPgliteDb);
