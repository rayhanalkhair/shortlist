import { createPgliteDb } from "../db/harness.ts";
import { defineApplyMigrationSuite } from "./migration-suite.ts";
import { defineAnswerBankSuite } from "./answers-suite.ts";
import { defineApplySuite } from "./suite.ts";
import { defineWhySuite } from "./why-suite.ts";

defineApplySuite("PGlite", createPgliteDb);
defineApplyMigrationSuite("PGlite", createPgliteDb);
defineAnswerBankSuite("PGlite", createPgliteDb);
defineWhySuite("PGlite", createPgliteDb);
