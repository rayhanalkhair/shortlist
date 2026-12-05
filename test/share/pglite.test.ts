import { defineShareOwnerSuite } from "./owner-suite.ts";
import { defineShareSubmitSuite } from "./submit-suite.ts";
import { defineShareServiceSuite } from "./service-suite.ts";
import { createPgliteDb } from "../db/harness.ts";
import { defineShareSchemaSuite } from "./schema-suite.ts";

defineShareSchemaSuite("PGlite", createPgliteDb);
defineShareServiceSuite("PGlite", createPgliteDb);
defineShareSubmitSuite("PGlite", createPgliteDb);
defineShareOwnerSuite("PGlite", createPgliteDb);
