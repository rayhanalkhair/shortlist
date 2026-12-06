import { createPgliteDb } from "../db/harness.ts";
import { defineAudioSuite } from "./audio-suite.ts";

defineAudioSuite("PGlite", createPgliteDb);
