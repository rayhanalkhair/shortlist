import { createPgliteDb } from "../db/harness.ts";
import { defineReviewSuite } from "./suite.ts";

defineReviewSuite("PGlite", createPgliteDb);
