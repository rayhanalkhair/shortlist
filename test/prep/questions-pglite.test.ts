import { createPgliteDb } from "../db/harness.ts";
import { defineQuestionSuite } from "./questions-suite.ts";

defineQuestionSuite("PGlite", createPgliteDb);
