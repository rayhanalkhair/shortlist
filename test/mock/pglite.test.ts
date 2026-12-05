import { createPgliteDb } from "../db/harness.ts";
import { defineAnswerSuite } from "./answer-suite.ts";
import { defineMockSuite } from "./suite.ts";
import { defineSummarySuite } from "./summary-suite.ts";

defineMockSuite("PGlite", createPgliteDb);
defineAnswerSuite("PGlite", createPgliteDb);
defineSummarySuite("PGlite", createPgliteDb);
