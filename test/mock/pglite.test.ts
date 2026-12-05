import { createPgliteDb } from "../db/harness.ts";
import { defineAnswerSuite } from "./answer-suite.ts";
import { defineMockSuite } from "./suite.ts";

defineMockSuite("PGlite", createPgliteDb);
defineAnswerSuite("PGlite", createPgliteDb);
