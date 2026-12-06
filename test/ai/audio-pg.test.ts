import { createPgDb } from "../db/harness.ts";
import { defineAudioSuite } from "./audio-suite.ts";

// Skipped unless TEST_PG_URL is set; run with `pnpm test:pg`.
const url = process.env.TEST_PG_URL;

defineAudioSuite("real Postgres", () => createPgDb(url ?? ""), !url);
