import { createPgliteDb } from "../db/harness.ts";
import { defineResumeSuite } from "./suite.ts";

defineResumeSuite("PGlite", createPgliteDb);
